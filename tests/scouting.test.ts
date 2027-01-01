import test from 'node:test';
import assert from 'node:assert/strict';
import { isGameFinished } from '../src/api.ts';
import {
  aggregateZones,
  buildLeagueBaseline,
  buildLeagueBaselineFromSnapshot,
  classifyShotZone,
  computeShotEfficiencySummary,
  DEFAULT_LEAGUE_BASELINE,
  formatBaselineComparatorLabel,
  formatSignedPct,
  type LeagueBaselineSnapshot,
  type NormalizedShot,
  type ZoneId,
} from '../src/shotZones.ts';
import {
  generateShotInsights,
  generateTeamShotInsights,
} from '../src/shotInsights.ts';
import {
  clearMemoryShotCachesForTest,
  extractNormalizedShots,
  isSnapshotMatching,
  loadTeamSeasonShots,
  readCachedShots,
  resolveBaselineWithFixtures,
  writeCachedShots,
} from '../src/seasonShots.ts';
import {
  createEmptyZoneCounts,
  refreshLeagueBaselineSnapshot,
} from '../netlify/shared/leagueBaselines.ts';
import type { FixtureDetailData, FixtureSummary } from '../src/types.ts';

function makeShot(overrides: Partial<NormalizedShot> = {}): NormalizedShot {
  return {
    eventId: `ev-${Math.random().toString(36).slice(2)}`,
    entityId: 'team-a',
    personId: 'player-1',
    name: 'Test Player',
    made: false,
    isThree: false,
    periodId: 1,
    svgX: 75,
    svgY: 20,
    ...overrides,
  };
}

function makeEmptySnapshot(
  overrides: Partial<LeagueBaselineSnapshot> = {}
): LeagueBaselineSnapshot {
  return {
    version: 1,
    leagueKey: '260',
    leagueSlug: 'bsl',
    websiteId: '260',
    seasonId: 'season-2026',
    updatedAt: new Date().toISOString(),
    gamesCount: 10,
    finishedGamesTotal: 10,
    totalShots: 0,
    processedFixtureIds: [],
    zones: createEmptyZoneCounts(),
    byTeam: {},
    ...overrides,
  };
}

test('mixed 2PT/3PT efficiency math matches hand calculation (5 pts, 1.67 PPS, 83.3% eFG)', () => {
  const shots: NormalizedShot[] = [
    makeShot({ made: true, isThree: false, svgX: 75, svgY: 18 }),
    makeShot({ made: true, isThree: true, svgX: 20, svgY: 95 }),
    makeShot({ made: false, isThree: false, svgX: 75, svgY: 42 }),
  ];
  const summary = computeShotEfficiencySummary(shots, DEFAULT_LEAGUE_BASELINE);
  assert.equal(summary.points, 5);
  assert.equal(summary.attempts, 3);
  assert.equal(Number(summary.pps.toFixed(2)), 1.67);
  assert.equal(Number(summary.efgPct.toFixed(1)), 83.3);
});

test('8/24 shooting denominator stays 33.3% FG when hiding missed markers visually', () => {
  const shots: NormalizedShot[] = Array.from({ length: 24 }, (_, idx) =>
    makeShot({
      eventId: `s-${idx}`,
      made: idx < 8,
      isThree: idx % 3 === 0,
      svgX: idx % 3 === 0 ? 22 : 75,
      svgY: idx % 3 === 0 ? 95 : 22,
    })
  );
  const visibleMadeMarkers = shots.filter((s) => s.made);
  assert.equal(visibleMadeMarkers.length, 8);

  // Analytics must run on all 24 attempts, not just the 8 visible made markers
  const summary = computeShotEfficiencySummary(shots, DEFAULT_LEAGUE_BASELINE);
  const zones = aggregateZones(shots, DEFAULT_LEAGUE_BASELINE);
  const insight = generateShotInsights({
    shots,
    zoneStats: zones,
    summary,
    baseline: DEFAULT_LEAGUE_BASELINE,
    metric: 'vsAvg',
    mode: 'dots',
    subjectName: 'Test Scorer',
    leagueLabel: 'BSL',
  });

  assert.equal(summary.made, 8);
  assert.equal(summary.attempts, 24);
  assert.equal(Number(summary.fgPct.toFixed(1)), 33.3);
  assert.match(insight.headline, /8-24 \(33\.3% FG/);
  assert.doesNotMatch(insight.headline, /100\.0% FG/);
});

test('12 left-side non-RA paint twos never claim wing/corner bias or empty 3PT strength', () => {
  // svgX=56, svgY=40 is inside the non-RA paint box (50.5..99.5, <=58) and left of center (<64)
  const shots: NormalizedShot[] = Array.from({ length: 12 }, (_, idx) =>
    makeShot({
      eventId: `p-${idx}`,
      made: idx < 3,
      isThree: false,
      svgX: 56,
      svgY: 40,
    })
  );
  for (const s of shots) {
    assert.equal(classifyShotZone(s), 'paint');
  }

  const zones = aggregateZones(shots, DEFAULT_LEAGUE_BASELINE);
  const summary = computeShotEfficiencySummary(shots, DEFAULT_LEAGUE_BASELINE);
  const report = generateTeamShotInsights({
    teamName: 'Paint Only Club',
    teamShots: shots,
    zoneStats: zones,
    summary,
    baseline: DEFAULT_LEAGUE_BASELINE,
    metric: 'vsAvg',
    mode: 'hex',
    players: [],
    extraRotationCount: 0,
    minFgaThreshold: 20,
    leagueLabel: 'BSL',
  });

  const combinedText = [report.headline, ...report.bullets.map((b) => b.text)].join(' ');
  assert.equal(report.archetype, 'Small Sample');
  assert.doesNotMatch(combinedText, /wing\/corner/i);
  assert.doesNotMatch(combinedText, /3-point range/i);
  assert.match(report.headline, /3-12 FG/);
});

test('30 paint-only misses never crown empty 3-point range as team strength', () => {
  const shots: NormalizedShot[] = Array.from({ length: 30 }, (_, idx) =>
    makeShot({
      eventId: `cold-paint-${idx}`,
      made: idx < 6, // 20% paint FG, 0 mid, 0 3PT
      isThree: false,
      svgX: 56,
      svgY: 42,
    })
  );
  const zones = aggregateZones(shots, DEFAULT_LEAGUE_BASELINE);
  const summary = computeShotEfficiencySummary(shots, DEFAULT_LEAGUE_BASELINE);
  const report = generateTeamShotInsights({
    teamName: 'Cold Paint Club',
    teamShots: shots,
    zoneStats: zones,
    summary,
    baseline: DEFAULT_LEAGUE_BASELINE,
    metric: 'vsAvg',
    mode: 'hex',
    players: [],
    extraRotationCount: 0,
    minFgaThreshold: 20,
    leagueLabel: 'BSL',
  });

  const strengthTexts = report.bullets.map((b) => `${b.label}: ${b.text}`).join(' ');
  assert.doesNotMatch(strengthTexts, /3-point range/i);
  assert.doesNotMatch(strengthTexts, /wing\/corner/i);
});

test('1-for-1 team does not receive an "elite" PPS verdict', () => {
  const shots = [makeShot({ made: true, isThree: false, svgX: 75, svgY: 18 })];
  const zones = aggregateZones(shots, DEFAULT_LEAGUE_BASELINE);
  const summary = computeShotEfficiencySummary(shots, DEFAULT_LEAGUE_BASELINE);
  const report = generateTeamShotInsights({
    teamName: 'Single Shot Club',
    teamShots: shots,
    zoneStats: zones,
    summary,
    baseline: DEFAULT_LEAGUE_BASELINE,
    metric: 'pps',
    mode: 'hex',
    players: [],
    extraRotationCount: 0,
    minFgaThreshold: 20,
    leagueLabel: 'BSL',
  });

  assert.equal(report.archetype, 'Small Sample');
  assert.doesNotMatch(report.headline, /elite/i);
});

test('snapshot identity check rejects mismatched season or websiteId (e.g. youth leagues on wid 236)', () => {
  const sl19Snap = makeEmptySnapshot({
    leagueKey: 'sl19',
    leagueSlug: 'sl19',
    websiteId: '236',
    seasonId: 'season-sl19',
    totalShots: 500,
    zones: { ...createEmptyZoneCounts(), rim: [500, 300] },
  });

  assert.equal(isSnapshotMatching(sl19Snap, '236', 'season-sl19'), true);
  assert.equal(isSnapshotMatching(sl19Snap, '236', 'season-sl16'), false);
  assert.equal(isSnapshotMatching(sl19Snap, '260', 'season-sl19'), false);
});

test('unified 120-shot exclusion cutoff matches between snapshot+extraShots and raw shots', () => {
  // Construct 90 team-a shots + 90 team-b shots in snapshot, plus 50 team-b extraShots -> 140 other shots (>=120)
  const snapshotShots: NormalizedShot[] = [
    ...Array.from({ length: 90 }, (_, i) =>
      makeShot({ eventId: `sa-${i}`, entityId: 'team-a', made: i < 45, svgX: 75, svgY: 18 })
    ),
    ...Array.from({ length: 90 }, (_, i) =>
      makeShot({ eventId: `sb-${i}`, entityId: 'team-b', made: i < 54, svgX: 75, svgY: 18 })
    ),
  ];
  const extraShots: NormalizedShot[] = Array.from({ length: 50 }, (_, i) =>
    makeShot({ eventId: `eb-${i}`, entityId: 'team-b', made: i < 30, svgX: 75, svgY: 18 })
  );

  const zones = createEmptyZoneCounts();
  const byTeam: Record<string, Record<ZoneId, [number, number]>> = {};
  for (const s of snapshotShots) {
    const z = classifyShotZone(s);
    zones[z][0] += 1;
    if (s.made) zones[z][1] += 1;
    if (!byTeam[s.entityId]) byTeam[s.entityId] = createEmptyZoneCounts();
    byTeam[s.entityId][z][0] += 1;
    if (s.made) byTeam[s.entityId][z][1] += 1;
  }

  const snap = makeEmptySnapshot({
    totalShots: snapshotShots.length,
    zones,
    byTeam,
  });

  const fromSnap = buildLeagueBaselineFromSnapshot(snap, {
    excludeEntityId: 'team-a',
    extraShots,
  });
  const fromRaw = buildLeagueBaseline([...snapshotShots, ...extraShots], {
    excludeEntityId: 'team-a',
  });

  assert.equal(fromSnap.sampleShots, 140);
  assert.equal(fromRaw.sampleShots, 140);
  assert.equal(
    Number(fromSnap.zones.rim.fgPct.toFixed(4)),
    Number(fromRaw.zones.rim.fgPct.toFixed(4))
  );
});

test('unknown shot outcomes (success: null/undefined) are not treated as misses', () => {
  const detail: FixtureDetailData = {
    fixture: {
      fixtureId: 'fx-1',
      status: 'FINISHED',
      competitors: [],
    },
    periodData: [
      {
        periodId: 1,
        events: [
          {
            eventId: 'e1',
            periodId: 1,
            entityId: 'team-a',
            personId: 'p1',
            eventType: '2pt',
            success: true,
            x: 10,
            y: 50,
          },
          {
            eventId: 'e2',
            periodId: 1,
            entityId: 'team-a',
            personId: 'p1',
            eventType: '2pt',
            success: null,
            x: 12,
            y: 50,
          },
          {
            eventId: 'e3',
            periodId: 1,
            entityId: 'team-a',
            personId: 'p1',
            eventType: '3pt',
            x: 28,
            y: 20,
          },
        ],
      },
    ],
  };

  const shots = extractNormalizedShots(detail);
  assert.equal(shots.length, 1);
  assert.equal(shots[0].made, true);
});

test('isGameFinished aligns with backend status handling and formatSignedPct avoids 0.%', () => {
  for (const st of ['CONFIRMED', 'FINISHED', 'FINAL', 'ENDED', 'COMPLETE', 'CLOSED', 'final']) {
    assert.equal(isGameFinished(st), true, `expected ${st} to be finished`);
  }
  assert.equal(isGameFinished('IN_PROGRESS'), false);
  assert.equal(formatSignedPct(0.04, 0), '0%');
  assert.equal(formatSignedPct(-0.04, 0), '0%');
  assert.equal(formatSignedPct(0, 1), '0.0%');
});

test('comparator label distinguishes league, opponents, and FIBA prior honestly', () => {
  assert.equal(
    formatBaselineComparatorLabel(DEFAULT_LEAGUE_BASELINE, 'BSL'),
    'vs FIBA Baseline'
  );
  const oppShots = Array.from({ length: 150 }, (_, i) =>
    makeShot({ eventId: `o-${i}`, entityId: 'opp-1', made: i % 2 === 0 })
  );
  const oppMap = new Map<string, NormalizedShot[]>([
    ['fx-1', [...oppShots, makeShot({ entityId: 'team-a' })]],
  ]);
  const oppBaseline = resolveBaselineWithFixtures({
    websiteId: '260',
    seasonId: 's1',
    serverSnapshot: null,
    shotsByFixture: oppMap,
    excludeEntityId: 'team-a',
  });
  assert.equal(oppBaseline.source, 'opponents');
  assert.equal(
    formatBaselineComparatorLabel(oppBaseline, 'BSL'),
    'vs Opponents (150 shots)'
  );
});

test('client shot cache treats legacy empty arrays and expired provisional games as retryable', () => {
  const store = new Map<string, string>();
  const prevStorage = globalThis.localStorage;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear(),
    },
  });

  try {
    clearMemoryShotCachesForTest();
    // Legacy bare empty array should NOT block refetch
    store.set('ba_pbp_shots_v1:fx-empty', '[]');
    assert.equal(readCachedShots('fx-empty'), null);

    // Expired provisional entry should return null so it refetches
    store.set(
      'ba_pbp_shots_v1:fx-late',
      JSON.stringify({ shots: [], fetchedAt: Date.now() - 20 * 60 * 1000, provisional: true })
    );
    assert.equal(readCachedShots('fx-late'), null);

    // Once populated with >=20 shots, it caches cleanly
    const fullGame = Array.from({ length: 24 }, (_, i) =>
      makeShot({ eventId: `fg-${i}` })
    );
    writeCachedShots('fx-late', fullGame);
    assert.equal(readCachedShots('fx-late')?.length, 24);
  } finally {
    clearMemoryShotCachesForTest();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: prevStorage,
    });
  }
});

test('server baseline refresh treats empty PBP as provisional and ingests once populated', async () => {
  const prevFetch = globalThis.fetch;
  let stage: 'empty' | 'populated' = 'empty';

  const makePbpEvents = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      eventType: i % 3 === 0 ? '3pt' : '2pt',
      entityId: i % 2 === 0 ? 'team-a' : 'team-b',
      success: i % 2 === 0,
      x: i % 3 === 0 ? 28 : 8,
      y: i % 3 === 0 ? 20 : 50,
    }));

  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('/fixtures?')) {
      return new Response(
        JSON.stringify({
          data: {
            seasonId: 'season-test',
            fixtures: [
              { fixtureId: 'fx-ready', status: { value: 'CONFIRMED' } },
              { fixtureId: 'fx-late', status: { value: 'FINISHED' } },
            ],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (url.includes('fixtureId=fx-ready')) {
      return new Response(
        JSON.stringify({ data: { periodData: [{ events: makePbpEvents(30) }] } }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (url.includes('fixtureId=fx-late')) {
      const events = stage === 'empty' ? [] : makePbpEvents(30);
      return new Response(
        JSON.stringify({ data: { periodData: [{ events }] } }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;

  try {
    const league = {
      key: '260',
      slug: 'bsl',
      name: 'BSL',
      shortName: 'BSL',
      websiteId: '260',
    };

    const run1 = await refreshLeagueBaselineSnapshot({ league, seasonId: 'season-test' });
    assert.ok(run1);
    assert.equal(run1.snapshot.gamesCount, 1);
    assert.equal(run1.snapshot.totalShots, 30);
    assert.equal(run1.remainingGames, 1);
    assert.ok(run1.snapshot.provisionalFixtures?.['fx-late']);

    // Simulate 4 hours passing and Sportradar populating coordinates for fx-late
    stage = 'populated';
    run1.snapshot.provisionalFixtures!['fx-late'].checkedAt = new Date(
      Date.now() - 4 * 60 * 60 * 1000
    ).toISOString();

    const run2 = await refreshLeagueBaselineSnapshot({
      league,
      seasonId: 'season-test',
      existing: run1.snapshot,
    });
    assert.ok(run2);
    assert.equal(run2.snapshot.gamesCount, 2);
    assert.equal(run2.snapshot.totalShots, 60);
    assert.equal(run2.remainingGames, 0);
    assert.equal(run2.snapshot.provisionalFixtures, undefined);

    // Running a third time must not double-count either fixture
    const run3 = await refreshLeagueBaselineSnapshot({
      league,
      seasonId: 'season-test',
      existing: run2.snapshot,
    });
    assert.ok(run3);
    assert.equal(run3.snapshot.totalShots, 60);
    assert.equal(run3.addedGames, 0);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('loadTeamSeasonShots skips stale leagueGames and mismatched snapshot for archived season', async () => {
  const prevFetch = globalThis.fetch;
  const fetchedUrls: string[] = [];

  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    fetchedUrls.push(url);
    if (url.includes('/entity_detail?')) {
      return new Response(
        JSON.stringify({
          data: {
            team: {
              fixtures: [
                {
                  fixtureId: 'fx-old-season',
                  status: { value: 'CONFIRMED' },
                  competitors: [{ entityId: 'team-a', name: 'Team A', isHome: true }],
                },
              ],
            },
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (url.includes('fixtureId=fx-old-season')) {
      return new Response(
        JSON.stringify({
          data: {
            fixture: { fixtureId: 'fx-old-season', status: 'CONFIRMED', competitors: [] },
            periodData: [
              {
                periodId: 1,
                events: [
                  {
                    eventId: 'old-1',
                    periodId: 1,
                    entityId: 'team-a',
                    personId: 'p1',
                    eventType: '2pt',
                    success: true,
                    x: 8,
                    y: 50,
                  },
                ],
              },
            ],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  try {
    clearMemoryShotCachesForTest();
    const currentSeasonGames: FixtureSummary[] = [
      {
        fixtureId: 'fx-current-season',
        status: { value: 'CONFIRMED' },
        competitors: [{ entityId: 'team-a', name: 'Team A', isHome: true }],
      },
    ];
    const wrongSeasonSnapshot = makeEmptySnapshot({
      websiteId: '260',
      seasonId: 'season-current',
      totalShots: 500,
      zones: { ...createEmptyZoneCounts(), rim: [500, 450] }, // 90% rim FG should be rejected
    });

    const res = await loadTeamSeasonShots({
      websiteId: '260',
      teamId: 'team-a',
      seasonId: 'season-archived',
      leagueGames: currentSeasonGames,
      leagueGamesSeasonId: 'season-current',
      serverBaselineSnapshot: wrongSeasonSnapshot,
    });

    assert.equal(res.teamShots.length, 1);
    assert.equal(res.teamShots[0].eventId, 'old-1');
    assert.ok(fetchedUrls.some((u) => u.includes('fx-old-season')));
    assert.ok(!fetchedUrls.some((u) => u.includes('fx-current-season')));
    // Mismatched 90%-rim snapshot must be ignored -> falls back to FIBA prior (~60%)
    assert.equal(res.leagueBaseline.source, 'prior');
    assert.ok(res.leagueBaseline.zones.rim.fgPct < 65);
  } finally {
    clearMemoryShotCachesForTest();
    globalThis.fetch = prevFetch;
  }
});

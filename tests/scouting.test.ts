import test from 'node:test';
import assert from 'node:assert/strict';
import { isGameFinished } from '../src/api.ts';
import {
  aggregateHexbins,
  aggregateZones,
  buildLeagueBaseline,
  buildLeagueBaselineFromSnapshot,
  classifyShotZone,
  computeShotEfficiencySummary,
  DEFAULT_LEAGUE_BASELINE,
  divergingThermalRgb,
  FIBA_ZONES,
  formatBaselineComparatorLabel,
  formatSignedPct,
  getHexFillColor,
  getZoneFillColor,
  type LeagueBaselineSnapshot,
  type NormalizedShot,
  type ZoneId,
} from '../src/shotZones.ts';
import {
  generateEfficiencyContours,
  pickSpatialCallouts,
} from '../src/shotContours.ts';
import {
  generateCompactPlayerNote,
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

test('rim SVG arc is centered on the rim (75, 15.75) and spans labelY=24', () => {
  const rim = FIBA_ZONES.find((z) => z.id === 'rim')!;
  const m = rim.path.match(
    /^M\s+([\d.]+)\s+([\d.]+)\s+L\s+([\d.]+)\s+([\d.]+)\s+A\s+([\d.]+)\s+([\d.]+)\s+0\s+1\s+1\s+([\d.]+)\s+([\d.]+)\s+Z$/
  );
  assert.ok(m, `unexpected rim path format: ${rim.path}`);
  const x1 = Number(m[3]);
  const y1 = Number(m[4]);
  const r = Number(m[5]);
  const x2 = Number(m[7]);
  const y2 = Number(m[8]);
  assert.equal(y1, 1);
  assert.equal(y2, 1);
  assert.equal(r, 16);
  const cx = (x1 + x2) / 2;
  const halfChord = Math.abs(x1 - x2) / 2;
  const cy = y1 + Math.sqrt(r * r - halfChord * halfChord);
  assert.ok(Math.abs(cx - 75) < 0.05, `expected cx≈75, got ${cx}`);
  assert.ok(Math.abs(cy - 15.75) < 0.05, `expected cy≈15.75, got ${cy}`);
  // labelY=24 must lie strictly inside the rim circle (y <= 31.75)
  assert.ok(rim.labelY < cy + r - 4);
});

test('hex lattice centers on the rim and produces zero overlapping edge bins across all radii', () => {
  const gridShots: NormalizedShot[] = [];
  for (let x = 4; x <= 146; x += 2) {
    for (let y = 4; y <= 136; y += 2) {
      gridShots.push(makeShot({ svgX: x, svgY: y, made: (x + y) % 4 === 0 }));
    }
  }
  const rimShot = makeShot({ svgX: 75, svgY: 15.75, made: true });
  for (const radius of [4.4, 5.2, 9]) {
    const rimBins = aggregateHexbins([rimShot], radius);
    assert.equal(rimBins.length, 1);
    assert.equal(rimBins[0].id, '0,0');
    assert.ok(Math.abs(rimBins[0].cx - 75) < 1e-6);
    assert.ok(Math.abs(rimBins[0].cy - 15.75) < 1e-6);

    const bins = aggregateHexbins(gridShots, radius);
    const minSpacing = radius * Math.sqrt(3) * 0.99;
    for (let i = 0; i < bins.length; i++) {
      assert.ok(bins[i].cx >= 2.2 && bins[i].cx <= 147.8);
      assert.ok(bins[i].cy >= 2.2 && bins[i].cy <= 137.8);
      for (let j = i + 1; j < bins.length; j++) {
        const d = Math.hypot(bins[i].cx - bins[j].cx, bins[i].cy - bins[j].cy);
        assert.ok(
          d >= minSpacing,
          `R=${radius} bins ${bins[i].id} and ${bins[j].id} overlap (d=${d.toFixed(2)} < ${minSpacing.toFixed(2)})`
        );
      }
    }
  }
});

test('extractNormalizedShots deduplicates eventIds, rejects NaN/out-of-bounds, and keeps center heaves out of corners', () => {
  const detail: FixtureDetailData = {
    fixture: { fixtureId: 'fx-clean', status: 'FINISHED', competitors: [] },
    periodData: [
      {
        periodId: 1,
        events: [
          { eventId: 'dup-1', periodId: 1, entityId: 't1', personId: 'p1', eventType: '2pt', success: true, x: 8, y: 50 },
          { eventId: 'dup-1', periodId: 1, entityId: 't1', personId: 'p1', eventType: '2pt', success: true, x: 8, y: 50 },
          { eventId: 'nan-1', periodId: 1, entityId: 't1', personId: 'p1', eventType: '3pt', success: false, x: Number.NaN, y: 50 },
          { eventId: 'oob-1', periodId: 1, entityId: 't1', personId: 'p1', eventType: '3pt', success: true, x: 120, y: 50 },
          { eventId: 'oob-2', periodId: 1, entityId: 't1', personId: 'p1', eventType: '2pt', success: false, x: 10, y: -5 },
          { eventId: 'heave-1', periodId: 1, entityId: 't1', personId: 'p1', eventType: '3pt', success: false, x: 6, y: 50 },
          { eventId: 'corner-1', periodId: 1, entityId: 't1', personId: 'p1', eventType: '3pt', success: true, x: 6, y: 3 },
        ],
      },
    ],
  };

  const shots = extractNormalizedShots(detail);
  assert.deepEqual(
    shots.map((s) => s.eventId),
    ['dup-1', 'heave-1', 'corner-1']
  );
  assert.equal(classifyShotZone(shots[1]), 'three_top');
  assert.equal(classifyShotZone(shots[2]), 'three_corner_l');
});

test('<120-shot baseline returns pure FIBA prior and hierarchical baseline calibrates lower-scoring leagues (BDSL)', () => {
  // 100 hot rim shots (<120) must return pure DEFAULT_LEAGUE_BASELINE without blending
  const hot100 = Array.from({ length: 100 }, (_, i) =>
    makeShot({ eventId: `h-${i}`, entityId: 'team-a', made: i < 90, svgX: 75, svgY: 18 })
  );
  const underCutoff = buildLeagueBaseline(hot100, { excludeEntityId: 'team-a' });
  assert.equal(underCutoff.source, 'prior');
  assert.equal(underCutoff.isEmpirical, false);
  assert.equal(underCutoff.zones.rim.fgPct, DEFAULT_LEAGUE_BASELINE.zones.rim.fgPct);

  // BDSL-like 5,732-shot snapshot (~0.838 PPS) must calibrate league-wide expected points near actual
  const bdslZones: Record<ZoneId, [number, number]> = {
    paint: [1023, 321],
    rim: [1856, 957],
    mid_left: [248, 74],
    mid_center: [178, 68],
    mid_right: [254, 85],
    three_corner_l: [142, 46],
    three_corner_r: [206, 54],
    three_wing_l: [711, 190],
    three_top: [411, 105],
    three_wing_r: [703, 202],
  };
  const snap = makeEmptySnapshot({
    leagueKey: '261',
    leagueSlug: 'bdsl',
    websiteId: '261',
    seasonId: 'bdsl-2026',
    gamesCount: 44,
    finishedGamesTotal: 44,
    totalShots: 5732,
    zones: bdslZones,
    byTeam: { 'team-1': bdslZones },
  });
  const bdslBase = buildLeagueBaselineFromSnapshot(snap);
  let actualPts = 0;
  let expPts = 0;
  for (const z of FIBA_ZONES) {
    const [att, made] = bdslZones[z.id];
    actualPts += made * (z.isThree ? 3 : 2);
    expPts += att * bdslBase.zones[z.id].pps;
  }
  // Previously drifted by -109.6 pts; hierarchical prior keeps league residual within 15 pts (<0.3%)
  assert.ok(
    Math.abs(actualPts - expPts) < 15,
    `expected BDSL league residual <15 pts, got ${(actualPts - expPts).toFixed(1)}`
  );
  assert.ok(Math.abs(bdslBase.overallPps - actualPts / 5732) < 0.005);
});

test('empty zones report 0 relative delta, divergingThermalRgb is continuous at 0, and PPS hex/zone fills align', () => {
  const rim1of2 = [
    makeShot({ made: true, svgX: 75, svgY: 18 }),
    makeShot({ made: false, svgX: 75, svgY: 18 }),
  ];
  const zones = aggregateZones(rim1of2, DEFAULT_LEAGUE_BASELINE);
  const emptyPaint = zones.find((z) => z.zone.id === 'paint')!;
  assert.equal(emptyPaint.attempts, 0);
  assert.equal(emptyPaint.relPct, 0);
  assert.equal(emptyPaint.relPps, 0);

  const left0 = divergingThermalRgb(-1e-6);
  const at0 = divergingThermalRgb(0);
  for (let i = 0; i < 3; i++) {
    assert.ok(Math.abs(left0[i] - at0[i]) <= 1, `RGB seam at t=0: ${left0} vs ${at0}`);
  }
  assert.deepEqual(divergingThermalRgb(1), [239, 68, 68]);

  // 1/2 at the rim (1.00 PPS) should render neutral gold in both Zones and Hex PPS modes
  const rimZone = zones.find((z) => z.zone.id === 'rim')!;
  const rimHex = aggregateHexbins(rim1of2, 4.4, DEFAULT_LEAGUE_BASELINE)[0];
  assert.ok(Math.abs(rimHex.shrunkPps - 1.0) < 1e-6);
  const zColor = getZoneFillColor(rimZone, 'pps', 2, 2, DEFAULT_LEAGUE_BASELINE);
  const hColor = getHexFillColor(rimHex, 'pps', 2, DEFAULT_LEAGUE_BASELINE);
  assert.ok(zColor.startsWith('rgba(234, 179, 8,'), `expected neutral gold zone fill, got ${zColor}`);
  assert.ok(hColor.startsWith('rgba(234, 179, 8,'), `expected neutral gold hex fill, got ${hColor}`);
});

test('0-for-10 volume contours stay empty and PPS spatial callouts lead with PPS without negative % confusion', () => {
  const zero10 = Array.from({ length: 10 }, (_, i) =>
    makeShot({ eventId: `z-${i}`, made: false, svgX: 75, svgY: 45 })
  );
  const contours = generateEfficiencyContours(zero10, 'volume', DEFAULT_LEAGUE_BASELINE);
  assert.equal(contours.bands.length, 0);
  assert.equal(contours.glows.length, 0);

  const bslLikeBase = {
    ...DEFAULT_LEAGUE_BASELINE,
    overallPps: 1.07,
    isEmpirical: true,
    source: 'league' as const,
    zones: {
      ...DEFAULT_LEAGUE_BASELINE.zones,
      rim: { fgPct: 65.5, pps: 1.31, sampleAttempts: 3717 },
    },
  };
  // 12-for-20 rim cluster = 60% = 1.20 PPS (hot in PPS vs 1.07, but -5.5% vs 65.5% rim avg)
  const shots = [
    ...Array.from({ length: 20 }, (_, i) =>
      makeShot({
        eventId: `rim-${i}`,
        made: i < 12,
        svgX: 75 + (i % 3) - 1,
        svgY: 16 + Math.floor(i / 7),
      })
    ),
    ...Array.from({ length: 6 }, (_, i) =>
      makeShot({ eventId: `sp-${i}`, made: i < 2, isThree: true, svgX: 15 + i * 22, svgY: 100 })
    ),
  ];
  const bins = aggregateHexbins(shots, 4.4, bslLikeBase);
  const callouts = pickSpatialCallouts(bins, 'pps', bslLikeBase);
  assert.ok(callouts.length >= 1);
  assert.equal(callouts[0].kind, 'hot');
  assert.match(callouts[0].text, /^\d+\.\d{2} PPS · \d+-\d+$/);
  assert.doesNotMatch(callouts[0].text, /%/);
});

test('scouting insights never praise 0-for-30 teams, preserve team names, adapt hints to mode, and honor baseline names', () => {
  const coords: Array<[number, number, boolean]> = [
    [75, 20, false],
    [75, 45, false],
    [25, 45, false],
    [125, 45, false],
    [20, 95, true],
    [130, 95, true],
  ];
  const zero30 = Array.from({ length: 30 }, (_, i) => {
    const [svgX, svgY, isThree] = coords[i % coords.length];
    return makeShot({ eventId: `z30-${i}`, made: false, isThree, svgX, svgY });
  });
  const zs = aggregateZones(zero30, DEFAULT_LEAGUE_BASELINE);
  const sum = computeShotEfficiencySummary(zero30, DEFAULT_LEAGUE_BASELINE);

  for (const metric of ['vsAvg', 'pps', 'volume'] as const) {
    const rep = generateTeamShotInsights({
      teamName: 'Zero Make FC',
      teamShots: zero30,
      zoneStats: zs,
      summary: sum,
      baseline: DEFAULT_LEAGUE_BASELINE,
      metric,
      mode: 'zones',
      players: [],
      extraRotationCount: 0,
      minFgaThreshold: 20,
      leagueLabel: 'BSL',
    });
    const combined = [rep.headline, ...rep.bullets.map((b) => `${b.label}: ${b.text}`)].join(' ');
    assert.doesNotMatch(combined, /No Major Leaks|Strong Shot Value|Main scoring hub/i);
    assert.doesNotMatch(rep.colorKeyHint, /Bigger hex/i);
    assert.ok(rep.bullets.every((b) => b.kind !== 'strength'));
  }

  // Team filter in ShotChartView must preserve full team name and not chop to "Basketball"
  const teamShots = zero30.map((s, i) => ({ ...s, made: i % 2 === 0 }));
  const teamRep = generateShotInsights({
    shots: teamShots,
    zoneStats: aggregateZones(teamShots, DEFAULT_LEAGUE_BASELINE),
    summary: computeShotEfficiencySummary(teamShots, DEFAULT_LEAGUE_BASELINE),
    baseline: DEFAULT_LEAGUE_BASELINE,
    metric: 'vsAvg',
    mode: 'zones',
    subjectName: 'SKN St. Pölten Basketball',
    subjectKind: 'team',
    leagueLabel: 'BSL',
  });
  assert.match(teamRep.headline, /^SKN St\. Pölten Basketball runs /);
  assert.doesNotMatch(teamRep.colorKeyHint, /Bigger hex/i);

  // Suffix-safe player formatting ("John Smith Jr." -> "Smith", not "Jr.")
  const jrRep = generateShotInsights({
    shots: teamShots,
    zoneStats: aggregateZones(teamShots, DEFAULT_LEAGUE_BASELINE),
    summary: computeShotEfficiencySummary(teamShots, DEFAULT_LEAGUE_BASELINE),
    baseline: DEFAULT_LEAGUE_BASELINE,
    metric: 'vsAvg',
    mode: 'hex',
    subjectName: 'John Smith Jr.',
    subjectKind: 'player',
    leagueLabel: 'BSL',
  });
  assert.match(jrRep.headline, /^Smith is /);

  // Compact player note must name FIBA baseline (not hardcoded "league avg") when prior is active
  const hotRimShots = Array.from({ length: 12 }, (_, i) =>
    makeShot({ eventId: `hr-${i}`, made: i < 10, svgX: 75, svgY: 18 })
  );
  const note = generateCompactPlayerNote({
    zoneStats: aggregateZones(hotRimShots, DEFAULT_LEAGUE_BASELINE),
    summary: computeShotEfficiencySummary(hotRimShots, DEFAULT_LEAGUE_BASELINE),
    baseline: DEFAULT_LEAGUE_BASELINE,
    metric: 'vsAvg',
    mode: 'hex',
    leagueLabel: 'BSL',
  });
  assert.doesNotMatch(note.text, /league avg|league average/i);
  assert.match(note.text, /FIBA baseline/i);

  // League-relative PPS thresholds on a BDSL (~0.84 PPS) baseline must not flag 0.90 PPS as a low-value spot
  const bdslBase = {
    ...DEFAULT_LEAGUE_BASELINE,
    overallPps: 0.84,
    overallEfgPct: 42.0,
    isEmpirical: true,
    source: 'league' as const,
  };
  const bdslTeamShots = Array.from({ length: 30 }, (_, i) =>
    makeShot({
      eventId: `bdsl-${i}`,
      made: i < 9, // 30% from 3PT = 0.90 PPS (> 0.84 BDSL avg)
      isThree: true,
      svgX: 20,
      svgY: 95,
    })
  );
  const bdslRep = generateTeamShotInsights({
    teamName: 'BDSL Club',
    teamShots: bdslTeamShots,
    zoneStats: aggregateZones(bdslTeamShots, bdslBase),
    summary: computeShotEfficiencySummary(bdslTeamShots, bdslBase),
    baseline: bdslBase,
    metric: 'pps',
    mode: 'hex',
    players: [],
    extraRotationCount: 0,
    minFgaThreshold: 20,
    leagueLabel: 'BDSL',
  });
  assert.ok(bdslRep.bullets.every((b) => b.label !== 'Low-Value Spots'));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeWidgetState } from '../src/api.ts';
import {
  buildLocalLeagueDirectorySlice,
  clearRecentSearches,
  executeGlobalSearch,
  fetchServerSearchDirectory,
  findHighlightSegments,
  isDirectoryFresh,
  mergeSearchDirectory,
  normalizeSearchText,
  parseDirectSearchTarget,
  readRecentSearches,
  removeRecentSearch,
  resetSearchDirectoryClientCache,
  saveRecentSearch,
  shouldFetchServerSearchDirectory,
  type SearchDirectorySnapshot,
} from '../src/globalSearch.ts';
import { LEAGUES } from '../src/leagues.ts';
import {
  mergeLeagueSlicesIntoDirectory,
  type LeagueDirectorySlice,
} from '../netlify/shared/searchDirectory.ts';
import { EDGE_LEAGUES } from '../netlify/shared/sportradar.ts';

function makeSampleDirectory(): SearchDirectorySnapshot {
  return {
    version: 1,
    updatedAt: '2027-01-01T12:00:00.000Z',
    leaguesLoaded: ['260', '262', '267', 'sl19'],
    leaguesTotal: 13,
    teams: [
      {
        id: 't-swans',
        name: 'Raiffeisen Swans Gmunden',
        code: 'SWG',
        leagueKey: '260',
        leagueShort: 'BSL',
        websiteId: '260',
        pos: 2,
        wins: 14,
        losses: 4,
      },
      {
        id: 't-flyers',
        name: 'Raiffeisen Flyers Wels',
        code: 'WELS',
        leagueKey: '260',
        leagueShort: 'BSL',
        websiteId: '260',
        pos: 1,
        wins: 15,
        losses: 3,
      },
      {
        id: 't-dukes',
        name: 'BK IMMOunited Dukes',
        code: 'DUK',
        leagueKey: '260',
        leagueShort: 'BSL',
        websiteId: '260',
        pos: 3,
        wins: 12,
        losses: 6,
      },
      {
        id: 't-piraten',
        name: 'Wörthersee Piraten',
        code: 'PIR',
        leagueKey: '262',
        leagueShort: 'B2L',
        websiteId: '262',
        pos: 1,
        wins: 13,
        losses: 2,
      },
      {
        id: 't-wels-u19',
        name: 'FCN Basket Wels U19',
        code: 'FCN',
        leagueKey: 'sl19',
        leagueShort: 'SL19',
        websiteId: '236',
        seasonId: '1ed78108-8cbc-11f1-ae30-3dff869fae94',
        pos: 2,
        wins: 9,
        losses: 2,
      },
    ],
    players: [
      {
        id: 'p-friedrich',
        name: 'Daniel Friedrich',
        teamId: 't-swans',
        teamName: 'Raiffeisen Swans Gmunden',
        leagueKey: '260',
        leagueShort: 'BSL',
        websiteId: '260',
        ppg: 16.4,
      },
      {
        id: 'p-friedrich',
        name: 'Daniel Friedrich',
        teamId: 't-swans',
        teamName: 'Raiffeisen Swans Gmunden',
        leagueKey: '267',
        leagueShort: 'Cup',
        websiteId: '267',
        ppg: 19.0,
      },
      {
        id: 'p-cup-only',
        name: 'Markus Cupheld',
        teamId: 't-underdog',
        teamName: 'Landesliga Underdogs',
        leagueKey: '267',
        leagueShort: 'Cup',
        websiteId: '267',
        ppg: 14.2,
      },
      {
        id: 'p-kohler',
        name: 'Lukas Köhler',
        teamId: 't-piraten',
        teamName: 'Wörthersee Piraten',
        leagueKey: '262',
        leagueShort: 'B2L',
        websiteId: '262',
        ppg: 18.7,
      },
      {
        id: 'p-lukas-bench',
        name: 'Lukas Gruber',
        teamId: 't-dukes',
        teamName: 'BK IMMOunited Dukes',
        leagueKey: '260',
        leagueShort: 'BSL',
        websiteId: '260',
        ppg: 2.1,
      },
      {
        id: 'p-dual',
        name: 'Stefan Vujošević',
        teamId: 't-piraten',
        teamName: 'Wörthersee Piraten',
        leagueKey: '262',
        leagueShort: 'B2L',
        websiteId: '262',
        ppg: 11.5,
      },
      {
        id: 'p-dual',
        name: 'Stefan Vujošević',
        teamId: 't-wels-u19',
        teamName: 'FCN Basket Wels U19',
        leagueKey: 'sl19',
        leagueShort: 'SL19',
        websiteId: '236',
        seasonId: '1ed78108-8cbc-11f1-ae30-3dff869fae94',
        ppg: 21.3,
      },
    ],
    games: [
      {
        id: 'g-swans-flyers-live',
        leagueKey: '260',
        leagueShort: 'BSL',
        websiteId: '260',
        homeId: 't-swans',
        homeName: 'Raiffeisen Swans Gmunden',
        homeCode: 'SWG',
        homeScore: 71,
        awayId: 't-flyers',
        awayName: 'Raiffeisen Flyers Wels',
        awayCode: 'WELS',
        awayScore: 69,
        status: 'IN_PROGRESS',
        startTime: '2027-01-02T18:00:00.000Z',
      },
      {
        id: 'g-swans-dukes-old',
        leagueKey: '260',
        leagueShort: 'BSL',
        websiteId: '260',
        homeId: 't-swans',
        homeName: 'Raiffeisen Swans Gmunden',
        homeCode: 'SWG',
        homeScore: 88,
        awayId: 't-dukes',
        awayName: 'BK IMMOunited Dukes',
        awayCode: 'DUK',
        awayScore: 77,
        status: 'CONFIRMED',
        startTime: '2026-11-15T17:00:00.000Z',
      },
    ],
  };
}

test('normalizes Austrian, German, and Slavic diacritics and highlights matches accurately', () => {
  assert.equal(normalizeSearchText('Wörthersee Piraten'), 'worthersee piraten');
  assert.equal(normalizeSearchText('Stefan Vujošević'), 'stefan vujosevic');
  assert.equal(normalizeSearchText('Marko Đorđević'), 'marko dordevic');
  assert.equal(normalizeSearchText('Groß-Enzersdorf'), 'gross enzersdorf');

  const segs1 = findHighlightSegments('Lukas Köhler', 'koh');
  assert.equal(segs1.map((s) => s.text).join(''), 'Lukas Köhler');
  assert.deepEqual(
    segs1.filter((s) => s.match).map((s) => s.text),
    ['Köh']
  );

  // Digraph query ("koehler") highlights umlaut text ("Köhler")
  const segs2 = findHighlightSegments('Lukas Köhler', 'koehler');
  assert.equal(segs2.map((s) => s.text).join(''), 'Lukas Köhler');
  assert.deepEqual(
    segs2.filter((s) => s.match).map((s) => s.text),
    ['Köhler']
  );

  // Reverse direction: umlaut query ("köhler") highlights digraph text ("Koehler")
  const segs3 = findHighlightSegments('Lukas Koehler', 'köhler');
  assert.equal(segs3.map((s) => s.text).join(''), 'Lukas Koehler');
  assert.deepEqual(
    segs3.filter((s) => s.match).map((s) => s.text),
    ['Koehler']
  );

  const segs4 = findHighlightSegments('Stefan Vujošević', 'vujosevic');
  assert.equal(segs4.map((s) => s.text).join(''), 'Stefan Vujošević');
  assert.deepEqual(
    segs4.filter((s) => s.match).map((s) => s.text),
    ['Vujošević']
  );
});

test('ranks players across leagues with diacritic/umlaut folding and suppresses Cup duplicates cleanly', () => {
  const dir = makeSampleDirectory();

  // Umlaut digraph search finds Lukas Köhler in B2L even when active league is BSL
  const kohler = executeGlobalSearch({
    directory: dir,
    query: 'koehler',
    activeLeagueKey: '260',
  });
  assert.equal(kohler.players.length, 1);
  assert.equal(kohler.players[0].player.id, 'p-kohler');
  assert.equal(kohler.players[0].player.leagueShort, 'B2L');

  // Normal search for Friedrich collapses Cup duplicate while keeping BSL entry
  const friedrich = executeGlobalSearch({
    directory: dir,
    query: 'Friedrich',
    activeLeagueKey: '260',
  });
  assert.equal(friedrich.players.length, 1);
  assert.equal(friedrich.players[0].player.leagueKey, '260');

  // Searching explicitly with "cup" surfaces the Cup entry
  const friedrichCup = executeGlobalSearch({
    directory: dir,
    query: 'Friedrich cup',
    activeLeagueKey: '260',
  });
  assert.equal(friedrichCup.players.length, 1);
  assert.equal(friedrichCup.players[0].player.leagueKey, '267');

  // Cup-only players are NOT suppressed on normal searches
  const cupOnly = executeGlobalSearch({
    directory: dir,
    query: 'Cupheld',
    activeLeagueKey: '260',
  });
  assert.equal(cupOnly.players.length, 1);
  assert.equal(cupOnly.players[0].player.id, 'p-cup-only');

  // Dual-league prospect (B2L + SL19) preserves both regular-season profiles
  const dual = executeGlobalSearch({
    directory: dir,
    query: 'Vujosevic',
    activeLeagueKey: '260',
  });
  assert.equal(dual.players.length, 2);
  assert.deepEqual(
    dual.players.map((r) => r.player.leagueKey).sort(),
    ['262', 'sl19']
  );

  // League scope strictly limits to activeLeagueKey
  const bslOnly = executeGlobalSearch({
    directory: dir,
    query: 'Lukas',
    activeLeagueKey: '260',
    scope: 'league',
  });
  assert.equal(bslOnly.players.length, 1);
  assert.equal(bslOnly.players[0].player.id, 'p-lukas-bench');
});

test('ranks two-team matchup queries and team codes accurately', () => {
  const dir = makeSampleDirectory();

  const matchup = executeGlobalSearch({
    directory: dir,
    query: 'Swans vs Flyers',
    activeLeagueKey: '260',
    nowMs: Date.parse('2027-01-02T18:30:00.000Z'),
  });
  assert.equal(matchup.games.length, 1);
  assert.equal(matchup.games[0].game.id, 'g-swans-flyers-live');

  const byCode = executeGlobalSearch({
    directory: dir,
    query: 'SWG',
    activeLeagueKey: '262',
  });
  assert.equal(byCode.teams[0].team.id, 't-swans');
});

test('parses basketballaustria.at ~w= URLs, raw UUIDs, and internal app URLs', () => {
  const b2lGameToken = `f~${encodeWidgetState({
    f: '11111111-2222-3333-4444-555555555555',
    z: 'shot_chart',
  })}`;
  const b2lLink = parseDirectSearchTarget(
    `https://www.basketballaustria.at/b2l/spielplan?~w=${b2lGameToken}`,
    '260'
  );
  assert.ok(b2lLink);
  assert.equal(b2lLink.kind, 'match');
  assert.equal(b2lLink.route.leagueKey, '262');
  assert.equal(b2lLink.route.fixtureId, '11111111-2222-3333-4444-555555555555');
  assert.equal(b2lLink.route.matchTab, 'shotchart');

  // Youth season encoded in ~w= resolves to SL19 automatically
  const sl19PlayerToken = `p~${encodeWidgetState({
    p: 'person-u19-99',
    s: '1ed78108-8cbc-11f1-ae30-3dff869fae94',
    z: 'statistics',
  })}`;
  const sl19Link = parseDirectSearchTarget(`~w=${sl19PlayerToken}`, '260');
  assert.ok(sl19Link);
  assert.equal(sl19Link.kind, 'person');
  assert.equal(sl19Link.route.leagueKey, 'sl19');
  assert.equal(sl19Link.route.personId, 'person-u19-99');
  assert.equal(sl19Link.route.personTab, 'statistics');

  // Bare UUID
  const uuidLink = parseDirectSearchTarget(
    'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    '261'
  );
  assert.ok(uuidLink);
  assert.equal(uuidLink.kind, 'match');
  assert.equal(uuidLink.route.leagueKey, '261');
  assert.equal(uuidLink.route.fixtureId, 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');

  // Internal scouting URL
  const scoutingLink = parseDirectSearchTarget(
    'https://scores.example.at/bsl/team/team-42/scouting',
    '262'
  );
  assert.ok(scoutingLink);
  assert.equal(scoutingLink.kind, 'scouting');
  assert.equal(scoutingLink.route.leagueKey, '260');
  assert.equal(scoutingLink.route.entityId, 'team-42');

  // Normal search text is NOT treated as a direct link
  assert.equal(parseDirectSearchTarget('Raiffeisen Swans Gmunden', '260'), null);
});

test('mergeSearchDirectory overlays live active-league updates without losing other leagues', () => {
  const serverDir = makeSampleDirectory();
  const bsl = LEAGUES.find((l) => l.key === '260')!;

  const localSlice = buildLocalLeagueDirectorySlice({
    league: bsl,
    standings: [
      {
        position: 1,
        results: {
          played: 19,
          wins: 15,
          losses: 4,
          standingPoints: 30,
          scoredFor: 1500,
          scoredAgainst: 1300,
        },
        team: {
          entityId: 't-swans',
          name: 'Raiffeisen Swans Gmunden',
          logoURL: 'https://img.example/swg.png',
        },
      },
    ],
    games: [
      {
        fixtureId: 'g-swans-flyers-live',
        status: { value: 'IN_PROGRESS' },
        startTimeUTC: '2027-01-02T18:00:00.000Z',
        competitors: [
          {
            entityId: 't-swans',
            name: 'Raiffeisen Swans Gmunden',
            code: 'SWG',
            isHome: true,
            score: 82,
          },
          {
            entityId: 't-flyers',
            name: 'Raiffeisen Flyers Wels',
            code: 'WELS',
            isHome: false,
            score: 80,
          },
        ],
      },
    ],
  });

  const merged = mergeSearchDirectory(serverDir, localSlice);
  const liveGame = merged.games.find((g) => g.id === 'g-swans-flyers-live');
  assert.equal(liveGame?.homeScore, 82);
  assert.equal(liveGame?.awayScore, 80);

  // Other leagues remain intact
  assert.ok(merged.teams.some((t) => t.id === 't-piraten' && t.leagueKey === '262'));
  assert.ok(merged.players.some((p) => p.id === 'p-kohler' && p.leagueKey === '262'));
});

test('mergeLeagueSlicesIntoDirectory preserves cached leagues when a refresh slice fails', () => {
  const existing = makeSampleDirectory();
  const subsetLeagues = EDGE_LEAGUES.filter((l) =>
    ['260', '262'].includes(l.key)
  );
  const slices: LeagueDirectorySlice[] = [
    {
      leagueKey: '260',
      ok: true,
      teams: [
        {
          id: 't-new-bsl',
          name: 'BC Vienna',
          code: 'VIE',
          leagueKey: '260',
          leagueShort: 'BSL',
          websiteId: '260',
        },
      ],
      players: [],
      games: [],
    },
    {
      leagueKey: '262',
      ok: false,
      teams: [],
      players: [],
      games: [],
    },
  ];

  const merged = mergeLeagueSlicesIntoDirectory(slices, existing, subsetLeagues);
  assert.deepEqual(merged.leaguesLoaded.sort(), ['260', '262']);
  // BSL replaced by fresh slice
  assert.equal(merged.teams.filter((t) => t.leagueKey === '260').length, 1);
  assert.equal(merged.teams.find((t) => t.leagueKey === '260')?.id, 't-new-bsl');
  // B2L preserved from existing snapshot despite ok: false
  assert.ok(merged.teams.some((t) => t.id === 't-piraten'));
  assert.ok(merged.players.some((p) => p.id === 'p-kohler'));
});

test('recent search history deduplicates, orders newest-first, removes, and clears', () => {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(k: string) {
      return store.has(k) ? store.get(k)! : null;
    },
    key(i: number) {
      return Array.from(store.keys())[i] ?? null;
    },
    removeItem(k: string) {
      store.delete(k);
    },
    setItem(k: string, v: string) {
      store.set(k, v);
    },
  };

  const prevDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    value: mockStorage,
    configurable: true,
    writable: true,
  });

  try {
    const dir = makeSampleDirectory();
    saveRecentSearch({ kind: 'team', team: dir.teams[0] });
    saveRecentSearch({ kind: 'player', player: dir.players[0] });
    saveRecentSearch({ kind: 'team', team: dir.teams[0] }); // re-visit moves to top

    const list = readRecentSearches();
    assert.equal(list.length, 2);
    assert.equal(list[0].kind, 'team');
    assert.equal(list[1].kind, 'player');

    const afterRemove = removeRecentSearch(list[0].key);
    assert.equal(afterRemove.length, 1);
    assert.equal(afterRemove[0].kind, 'player');

    const afterClear = clearRecentSearches();
    assert.equal(afterClear.length, 0);
  } finally {
    if (prevDesc) {
      Object.defineProperty(globalThis, 'localStorage', prevDesc);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  }
});

test('fetchServerSearchDirectory avoids refetch loops when server returns stale or incomplete snapshots', async () => {
  resetSearchDirectoryClientCache();
  const prevFetch = globalThis.fetch;
  let fetchCount = 0;

  const staleComplete: SearchDirectorySnapshot = {
    ...makeSampleDirectory(),
    updatedAt: new Date(Date.now() - 8 * 60 * 60 * 1000).toISOString(), // 8h old
    leaguesLoaded: EDGE_LEAGUES.map((l) => l.key),
    leaguesTotal: EDGE_LEAGUES.length,
  };

  globalThis.fetch = (async () => {
    fetchCount += 1;
    return new Response(JSON.stringify(staleComplete), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    // 3.3h old complete snapshot is treated as fresh (aligned with 6h server TTL)
    const threeHoursOld: SearchDirectorySnapshot = {
      ...staleComplete,
      updatedAt: new Date(Date.now() - 3.3 * 60 * 60 * 1000).toISOString(),
    };
    assert.equal(isDirectoryFresh(threeHoursOld), true);
    assert.equal(shouldFetchServerSearchDirectory(threeHoursOld), false);

    // Fetching an 8h-old snapshot succeeds once, then cooldown + client fetchedAt prevent immediate re-fetch loops
    const first = await fetchServerSearchDirectory();
    assert.ok(first);
    assert.equal(fetchCount, 1);
    assert.equal(shouldFetchServerSearchDirectory(first), false);

    const second = await fetchServerSearchDirectory();
    assert.equal(second, first);
    assert.equal(fetchCount, 1);
  } finally {
    globalThis.fetch = prevFetch;
    resetSearchDirectoryClientCache();
  }
});

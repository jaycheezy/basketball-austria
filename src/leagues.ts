export interface LeagueConfig {
  key: string;
  slug: string;
  name: string;
  shortName: string;
  websiteId: string;
  seasonId?: string;
  group: 'Pro & Cup' | 'Youth (Nachwuchs)';
  hasStandings: boolean;
}

export const LEAGUES: LeagueConfig[] = [
  {
    key: '260',
    slug: 'bsl',
    name: 'win2day Basketball Superliga',
    shortName: 'BSL',
    websiteId: '260',
    group: 'Pro & Cup',
    hasStandings: true,
  },
  {
    key: '261',
    slug: 'bdsl',
    name: 'win2day Damen Superliga',
    shortName: 'BDSL',
    websiteId: '261',
    group: 'Pro & Cup',
    hasStandings: true,
  },
  {
    key: '262',
    slug: 'b2l',
    name: 'Basketball Zweite Liga',
    shortName: 'B2L',
    websiteId: '262',
    group: 'Pro & Cup',
    hasStandings: true,
  },
  {
    key: '263',
    slug: 'bd2l',
    name: 'Damen Zweite Liga',
    shortName: 'BD2L',
    websiteId: '263',
    group: 'Pro & Cup',
    hasStandings: true,
  },
  {
    key: '265',
    slug: 'dnl',
    name: 'Damen National League',
    shortName: 'DNL',
    websiteId: '265',
    seasonId: '057a40a3-8a92-11f1-85cf-c169ebe51eff',
    group: 'Pro & Cup',
    hasStandings: true,
  },
  {
    key: '267',
    slug: 'cup',
    name: 'Cup Herren',
    shortName: 'Cup',
    websiteId: '267',
    group: 'Pro & Cup',
    hasStandings: false,
  },
  {
    key: '266',
    slug: 'damen-cup',
    name: 'Cup Damen',
    shortName: 'Damen Cup',
    websiteId: '266',
    group: 'Pro & Cup',
    hasStandings: false,
  },
  {
    key: '264',
    slug: 'supercup',
    name: 'Supercup',
    shortName: 'Supercup',
    websiteId: '264',
    group: 'Pro & Cup',
    hasStandings: false,
  },
  {
    key: '329',
    slug: 'rbb',
    name: 'Rollstuhl Bundesliga',
    shortName: 'RBB',
    websiteId: '329',
    group: 'Pro & Cup',
    hasStandings: true,
  },
  {
    key: 'sl19',
    slug: 'sl19',
    name: 'SL19',
    shortName: 'SL19',
    websiteId: '236',
    seasonId: '1ed78108-8cbc-11f1-ae30-3dff869fae94',
    group: 'Youth (Nachwuchs)',
    hasStandings: true,
  },
  {
    key: 'sl19w',
    slug: 'sl19w',
    name: 'SL19 weiblich',
    shortName: 'SL19w',
    websiteId: '236',
    seasonId: '8fe863f9-8cbc-11f1-bb41-fb9daef400ae',
    group: 'Youth (Nachwuchs)',
    hasStandings: true,
  },
  {
    key: 'sl16',
    slug: 'sl16',
    name: 'SL16',
    shortName: 'SL16',
    websiteId: '236',
    seasonId: '25c55ee6-8cba-11f1-a02e-f7aacb9bd9f0',
    group: 'Youth (Nachwuchs)',
    hasStandings: true,
  },
  {
    key: 'sl16w',
    slug: 'sl16w',
    name: 'SL16 weiblich',
    shortName: 'SL16w',
    websiteId: '236',
    seasonId: '90455c99-8cbb-11f1-a355-152e9543e28e',
    group: 'Youth (Nachwuchs)',
    hasStandings: true,
  },
];

export const DEFAULT_LEAGUE = LEAGUES[0];

export function resolveLeagueByParam(param: string | null | undefined): LeagueConfig | undefined {
  if (!param) return undefined;
  const normalized = param.trim().toLowerCase();
  return LEAGUES.find(
    (l) => l.key.toLowerCase() === normalized || l.slug.toLowerCase() === normalized
  );
}

export function isYouthLeague(param: string | null | undefined): boolean {
  return resolveLeagueByParam(param)?.group === 'Youth (Nachwuchs)';
}

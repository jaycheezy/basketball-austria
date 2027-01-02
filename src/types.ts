export type GameStatus =
  | 'SCHEDULED'
  | 'PENDING'
  | 'WARM_UP'
  | 'ON_PITCH'
  | 'ABOUT_TO_START'
  | 'IN_PROGRESS'
  | 'FINISHED'
  | 'CONFIRMED'
  | string;

export interface TeamColors {
  primary?: string | null;
  secondary?: string | null;
  tertiary?: string | null;
}

export interface Competitor {
  entityId: string;
  name: string;
  code?: string | null;
  logo?: string | null;
  isHome: boolean;
  score?: string | number | null;
  secondaryScore?: string | number | null;
  resultPlace?: number | null;
  resultStatus?: string | null;
  colors?: TeamColors;
  link?: {
    queryParams?: Record<string, string>;
  };
}

export interface FixtureBroadcast {
  broadcaster?: string | null;
  broadcastURL?: string | null;
  startTimeLocal?: string | null;
}

export interface FixtureSummary {
  fixtureId: string;
  name?: string | null;
  round?: string | number | null;
  roundCode?: string | null;
  fixtureType?: string | null;
  startTimeLocal?: string | null;
  startTimeUTC?: string | null;
  status: {
    label?: string;
    value: GameStatus;
  };
  timesUnconfirmed?: boolean;
  timezone?: string | null;
  venue?: string | null;
  venueId?: string | null;
  competitors: Competitor[];
  broadcasts?: FixtureBroadcast[];
  link?: string | null;
}

export interface PlayerStatsValues {
  minutes?: string | null;
  points?: number | null;
  pointsTwoMade?: number | null;
  pointsTwoAttempted?: number | null;
  pointsTwoPercentage?: number | null;
  pointsThreeMade?: number | null;
  pointsThreeAttempted?: number | null;
  pointsThreePercentage?: number | null;
  freeThrowsMade?: number | null;
  freeThrowsAttempted?: number | null;
  freeThrowsPercentage?: number | null;
  rebounds?: number | null;
  reboundsOffensive?: number | null;
  reboundsDefensive?: number | null;
  assists?: number | null;
  steals?: number | null;
  blocks?: number | null;
  blocksReceived?: number | null;
  turnovers?: number | null;
  foulsTotal?: number | null;
  foulsDrawn?: number | null;
  pointsInThePaint?: number | null;
  plusMinus?: number | null;
  efficiency?: number | null;
  [key: string]: string | number | null | undefined;
}

export interface PlayerBoxRow {
  personId: string;
  personName: string;
  personImage?: string | null;
  bib?: string | null;
  position?: string | null;
  starter?: boolean;
  participated?: boolean;
  active?: boolean;
  didNotPlayReason?: string | null;
  entityId: string;
  statistics: PlayerStatsValues;
}

export interface StatHeader {
  key: string;
  name: string;
  code?: string | null;
}

export interface TeamStatisticsBlock {
  entity: PlayerStatsValues & Record<string, number | string | null | undefined>;
  extra?: {
    foulsTotal?: number | null;
    rebounds?: number | null;
    reboundsDefensive?: number | null;
    reboundsOffensive?: number | null;
    turnovers?: number | null;
  };
  persons: Array<{
    headers: StatHeader[];
    rows: PlayerBoxRow[];
  }>;
}

export interface EntityStatLabel {
  key: string;
  name: string;
  code?: string | null;
}

export interface PeriodData {
  periodId: number;
  isOvertime?: boolean;
  isShootout?: boolean;
  started?: boolean;
  ended?: boolean;
  durationMinutes?: number;
  elapsedMinutesBeforePeriod?: number;
  labels?: {
    start?: string;
    end?: string;
    shortLabel?: string;
  };
  teamScore?: Record<string, number>;
  events?: PlayByPlayEvent[];
}

export interface PlayByPlayEvent {
  eventId: string;
  periodId: number;
  clock?: string | null;
  entityId?: string | null;
  personId?: string | null;
  personImage?: string | null;
  bib?: string | null;
  name?: string | null;
  eventType?: string | null;
  eventSubType?: string | null;
  desc?: string | null;
  success?: boolean | null;
  successString?: string | null;
  scores?: Record<string, number>;
  x?: number | null;
  y?: number | null;
}

export interface StaffMember {
  personId: string;
  name: string;
  role: string;
  roleLabel?: string | null;
  imageURL?: string | null;
  entityId?: string | null;
}

export interface FixtureDetailData {
  banner?: {
    competition?: { id?: string; name?: string };
    season?: { id?: string; name?: string };
    fixture?: {
      id?: string;
      name?: string;
      startDateTime?: string;
      status?: GameStatus;
      venue?: string | null;
      attendance?: number | null;
      competitors?: Competitor[];
    };
  };
  fixture: {
    fixtureId: string;
    seasonId?: string;
    competitionName?: string | null;
    name?: string | null;
    startTimeLocal?: string | null;
    startTimeUTC?: string | null;
    status: GameStatus;
    statusLabel?: string | null;
    venue?: string | null;
    attendance?: number | null;
    competitors: Competitor[];
    broadcasts?: FixtureBroadcast[];
    profile?: {
      numberOfPeriods?: number;
      periodLength?: number;
      overtimeLength?: number;
      foulsBeforeBonus?: number;
    };
  };
  periodData?: PeriodData[];
  seasonId?: string;
  sub?: string;
  statistics?: {
    advancedStatsEnabled?: boolean;
    data?: {
      base?: {
        home: TeamStatisticsBlock;
        away: TeamStatisticsBlock;
      };
      advanced?: {
        home: TeamStatisticsBlock;
        away: TeamStatisticsBlock;
      };
    };
    entitiesLabels?: EntityStatLabel[];
  };
  analysis?: {
    headers?: StatHeader[];
    home?: {
      periods?: Array<Record<string, number | string | null>>;
      total?: Record<string, number | string | null>;
    };
    away?: {
      periods?: Array<Record<string, number | string | null>>;
      total?: Record<string, number | string | null>;
    };
  };
  leaders?: Array<{
    header: StatHeader;
    data: Array<{
      entity?: { id: string };
      person: {
        id: string;
        name: string;
        bib?: string | null;
        imageURL?: string | null;
      };
      value: number | string;
    }>;
  }>;
  teamStaff?: Record<string, StaffMember[]>;
}

export interface StandingRow {
  position: number;
  results: {
    played: number;
    wins: number;
    losses: number;
    standingPoints: number;
    scoredFor: number;
    scoredAgainst: number;
    resultString?: string | null;
    streak?: number | null;
    streakHome?: number | null;
    streakAway?: number | null;
  };
  team: {
    entityId: string;
    name: string;
    logoURL?: string | null;
    color?: string | null;
  };
}

export interface StandingsData {
  standings?: Array<{
    label?: string;
    rows: StandingRow[];
  }>;
}

export interface WidgetLink {
  queryParams?: Record<string, string>;
}

export interface FeaturedFixtureItem {
  fixtureId?: string;
  startTimeLocal?: string | null;
  startTimeUTC?: string | null;
  startDateTime?: string | null;
  venue?: string | { name?: string | null } | null;
  status?: GameStatus;
  competitors?: {
    home?: Competitor;
    away?: Competitor;
  };
}

export interface EntityDetailSummary {
  featuredFixtures?: {
    previous?: FeaturedFixtureItem | null;
    last?: FeaturedFixtureItem | null;
    next?: FeaturedFixtureItem | null;
  };
  featuredStatLeaders?: {
    card?: {
      header?: { code?: string; name?: string };
      items?: Array<{
        person: {
          id: string;
          name: string;
          imageURL?: string | null;
          link?: WidgetLink;
        };
        value: number | string;
      }>;
    };
  };
  teamPerformanceStats?: {
    items?: Array<{ key: string; value: number | string }>;
  };
}

export interface EntityRosterPlayer {
  id: string;
  name: string;
  bib?: string | null;
  age?: number | null;
  height?: number | null;
  heightImperial?: string | null;
  nationality?: string | null;
  imageURL?: string | null;
  status?: string | null;
  position?: { code?: string; name?: string } | null;
  link?: WidgetLink;
}

export interface EntityStatGroup {
  label: { key: string; text: string };
  headers: StatHeader[];
  statistics: Array<{
    person: {
      id?: string;
      name: string;
      imageURL?: string | null;
      link?: WidgetLink;
    };
    statistics: Array<number | string | null>;
  }>;
}

export interface EntityDetailData {
  sub?: string;
  team: {
    banner?: {
      name: string;
      color?: string | null;
      logoURL?: string | null;
    };
    summary?: EntityDetailSummary;
    roster?: {
      players?: { rows?: EntityRosterPlayer[] };
      staff?: { items?: StaffMember[] };
    };
    fixtures?: FixtureSummary[];
    statistics?: {
      personPerformance?: { items?: EntityStatGroup[] };
      teamPerformance?: { items?: Array<{ key: string; value: number | string }> };
    };
  };
}

export interface PersonDetailData {
  sub?: string;
  person: {
    id: string;
    name: string;
    bib?: string | null;
    imageURL?: string | null;
    teamId?: string | null;
    teamName?: string | null;
    teamImage?: string | null;
    colors?: TeamColors;
    averages?: Array<{ key: string; name: string; code?: string; value: number | string }>;
    info?: Array<{ key: string; label: string; value: string | number | null }>;
    social?: {
      instagram?: string | null;
      facebook?: string | null;
      twitter?: string | null;
      website?: string | null;
      wikipedia?: string | null;
    } | null;
  };
  statistics?: {
    headers: StatHeader[];
    rows: Array<{
      seasonName: string;
      seasonYear?: number;
      team: { id: string; name: string; imageURL?: string | null };
      statistics: Array<number | string | null>;
    }>;
  };
  log?: {
    activeSeason?: string;
    competitions?: Record<
      string,
      {
        name?: string;
        seasons?: Array<{ seasonId: string; nameLocal?: string }>;
      }
    >;
    headers: StatHeader[];
    rows: Array<{
      date: string;
      entityId: string;
      name: string;
      imageURL?: string | null;
      result?: { label?: string; value?: string };
      score?: string;
      statistics: Array<number | string | null>;
    }>;
  };
}

export interface StatLeaderCategory {
  header: StatHeader;
  data: Array<{
    entity: {
      entityId?: string;
      name: string;
      imageURL?: string | null;
    };
    person: {
      id?: string;
      name: string;
      bib?: string | null;
      imageURL?: string | null;
      link?: WidgetLink;
    };
    value: number | string;
  }>;
}

export interface StatPersonsCategory {
  label: { key: string; text: string };
  headers: StatHeader[];
  statistics: Array<{
    entity: {
      entityId?: string;
      name: string;
      imageURL?: string | null;
      link?: WidgetLink;
    };
    person: {
      id?: string;
      name: string;
      imageURL?: string | null;
      link?: WidgetLink;
    };
    statistics: Array<number | string | null>;
  }>;
}

export interface LeagueTeamOption {
  entityId: string;
  name: string;
  code: string;
  logoURL?: string | null;
  position?: number;
  wins?: number;
  losses?: number;
}

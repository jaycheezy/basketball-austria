import {
  formatDateTimeBadge,
  formatPeriodShort,
  isGameFinished,
  isGameLive,
  normalizeTeamGlowColor,
} from '../api';
import type { FixtureDetailData, StandingRow } from '../types';

interface ScoreboardHeroProps {
  detail: FixtureDetailData;
  standingsByEntity: Record<string, StandingRow>;
  onOpenTeam: (entityId: string) => void;
}

export function ScoreboardHero({ detail, standingsByEntity, onOpenTeam }: ScoreboardHeroProps) {
  const { fixture, periodData = [], banner } = detail;
  const home = fixture.competitors.find((c) => c.isHome) || fixture.competitors[0];
  const away = fixture.competitors.find((c) => !c.isHome) || fixture.competitors[1];

  const finished = isGameFinished(fixture.status);
  const live = isGameLive(fixture.status);

  const homeScore = home?.score != null ? Number(home.score) : null;
  const awayScore = away?.score != null ? Number(away.score) : null;
  const hasScores = homeScore !== null && awayScore !== null;

  const homeWinning = hasScores && homeScore > awayScore;
  const awayWinning = hasScores && awayScore > homeScore;

  const homeColor = normalizeTeamGlowColor(home?.colors?.primary, '#991b1b');
  const awayColor = normalizeTeamGlowColor(away?.colors?.primary, '#1e40af');

  const homeStanding = home ? standingsByEntity[home.entityId] : undefined;
  const awayStanding = away ? standingsByEntity[away.entityId] : undefined;

  const { date, time } = formatDateTimeBadge(fixture.startTimeLocal || fixture.startTimeUTC);
  const compName =
    fixture.competitionName || banner?.competition?.name || 'Basketball Austria';

  const currentPeriod = periodData.find((p) => p.started && !p.ended) || periodData[periodData.length - 1];

  return (
    <section className="hero-wrap">
      <div
        className="hero-glow"
        style={{
          background: `radial-gradient(circle at 18% 35%, ${homeColor}77 0%, transparent 56%), radial-gradient(circle at 82% 35%, ${awayColor}77 0%, transparent 56%)`,
        }}
      />

      <div className="hero-content">
        <div className="hero-league-line">
          <span>{compName}</span>
          {fixture.venue && (
            <>
              <span>·</span>
              <span>{fixture.venue}</span>
            </>
          )}
        </div>

        <div className="hero-grid">
          {/* Home Team (Left) */}
          <div className="hero-team-side home">
            <button
              type="button"
              className="hero-team-badge"
              onClick={() => home && onOpenTeam(home.entityId)}
            >
              {home?.logo && (
                <img src={home.logo} alt={home.name} className="hero-logo" />
              )}
              <span className="hero-code">{home?.code || 'HOME'}</span>
              {homeStanding && (
                <span className="hero-record">
                  {homeStanding.results.wins}-{homeStanding.results.losses}
                </span>
              )}
            </button>

            {hasScores && (
              <div className="hero-score-wrap">
                {finished && homeWinning && <span className="winner-arrow left" />}
                <span
                  className={`hero-score ${
                    finished && awayWinning ? 'dimmed' : ''
                  }`}
                >
                  {homeScore}
                </span>
              </div>
            )}
          </div>

          {/* Center Status */}
          <div className="hero-center">
            {live ? (
              <>
                <span className="hero-status live">
                  <span className="live-dot" />
                  LIVE
                </span>
                {currentPeriod && (
                  <span className="hero-substatus">
                    {formatPeriodShort(currentPeriod.periodId)}
                  </span>
                )}
              </>
            ) : finished ? (
              <>
                <span className="hero-status">Final</span>
                <span className="hero-substatus">{date}</span>
              </>
            ) : (
              <>
                <span className="hero-status">{time || 'TBD'}</span>
                <span className="hero-substatus">{date}</span>
              </>
            )}
          </div>

          {/* Away Team (Right) */}
          <div className="hero-team-side away">
            <button
              type="button"
              className="hero-team-badge"
              onClick={() => away && onOpenTeam(away.entityId)}
            >
              {away?.logo && (
                <img src={away.logo} alt={away.name} className="hero-logo" />
              )}
              <span className="hero-code">{away?.code || 'AWAY'}</span>
              {awayStanding && (
                <span className="hero-record">
                  {awayStanding.results.wins}-{awayStanding.results.losses}
                </span>
              )}
            </button>

            {hasScores && (
              <div className="hero-score-wrap">
                <span
                  className={`hero-score ${
                    finished && homeWinning ? 'dimmed' : ''
                  }`}
                >
                  {awayScore}
                </span>
                {finished && awayWinning && <span className="winner-arrow right" />}
              </div>
            )}
          </div>
        </div>

        {/* Quarter-by-Quarter Strip */}
        {periodData.length > 0 && home && away && (
          <div className="hero-quarters">
            {periodData.map((p) => {
              const hs = p.teamScore?.[home.entityId] ?? 0;
              const as = p.teamScore?.[away.entityId] ?? 0;
              return (
                <span key={p.periodId} className="hero-quarter-pill">
                  <strong>{formatPeriodShort(p.periodId)}</strong>
                  {hs}-{as}
                </span>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

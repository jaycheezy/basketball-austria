import { Image as ImageIcon, Tv } from 'lucide-react';
import {
  formatDateTimeBadge,
  formatPeriodShort,
  isGameFinished,
  isGameLive,
  normalizeTeamGlowColor,
} from '../api';
import { useI18n } from '../i18n';
import type { FixtureDetailData, FixtureSummary, StandingRow } from '../types';

interface ScoreboardHeroProps {
  detail?: FixtureDetailData | null;
  summary?: FixtureSummary | null;
  leagueName?: string;
  standingsByEntity: Record<string, StandingRow>;
  onOpenTeam: (entityId: string) => void;
  onShareFinalCard?: () => void;
}

export function ScoreboardHero({
  detail,
  summary,
  leagueName,
  standingsByEntity,
  onOpenTeam,
  onShareFinalCard,
}: ScoreboardHeroProps) {
  const { msg } = useI18n();
  const source = detail?.fixture || summary;

  if (!source) {
    return (
      <section className="hero-wrap" aria-busy="true" aria-label="Loading scoreboard">
        <div className="hero-content">
          <div className="hero-league-line">
            <span className="skeleton" style={{ width: 168, height: 12, borderRadius: 4 }} />
          </div>
          <div className="hero-grid">
            <div className="hero-team-side home">
              <div className="hero-team-badge">
                <span className="skeleton" style={{ width: 44, height: 44, borderRadius: 999 }} />
                <span className="skeleton" style={{ width: 32, height: 12, borderRadius: 4 }} />
              </div>
              <span className="skeleton" style={{ width: 44, height: 34, borderRadius: 6 }} />
            </div>
            <div className="hero-center">
              <span className="skeleton" style={{ width: 42, height: 14, borderRadius: 4 }} />
              <span className="skeleton" style={{ width: 38, height: 11, borderRadius: 4, marginTop: 4 }} />
            </div>
            <div className="hero-team-side away">
              <div className="hero-team-badge">
                <span className="skeleton" style={{ width: 44, height: 44, borderRadius: 999 }} />
                <span className="skeleton" style={{ width: 32, height: 12, borderRadius: 4 }} />
              </div>
              <span className="skeleton" style={{ width: 44, height: 34, borderRadius: 6 }} />
            </div>
          </div>
          <div className="hero-quarters">
            {Array.from({ length: 4 }).map((_, i) => (
              <span key={i} className="skeleton" style={{ width: 58, height: 19, borderRadius: 6 }} />
            ))}
          </div>
        </div>
      </section>
    );
  }

  const periodData = detail?.periodData || [];
  const home = source.competitors.find((c) => c.isHome) || source.competitors[0];
  const away = source.competitors.find((c) => !c.isHome) || source.competitors[1];

  const statusValue = detail ? detail.fixture.status : summary?.status?.value;
  const finished = isGameFinished(statusValue);
  const live = isGameLive(statusValue);

  const homeScore = home?.score != null ? Number(home.score) : null;
  const awayScore = away?.score != null ? Number(away.score) : null;
  const hasScores = homeScore !== null && awayScore !== null;

  const homeWinning = hasScores && homeScore > awayScore;
  const awayWinning = hasScores && awayScore > homeScore;

  const homeColor = home?.colors?.primary
    ? normalizeTeamGlowColor(home.colors.primary, '#272a36')
    : '#272a36';
  const awayColor = away?.colors?.primary
    ? normalizeTeamGlowColor(away.colors.primary, '#272a36')
    : '#272a36';

  const homeStanding = home ? standingsByEntity[home.entityId] : undefined;
  const awayStanding = away ? standingsByEntity[away.entityId] : undefined;

  const { date, time } = formatDateTimeBadge(source.startTimeLocal || source.startTimeUTC);
  const compName =
    detail?.fixture.competitionName ||
    detail?.banner?.competition?.name ||
    leagueName ||
    'Basketball Austria';

  const currentPeriod =
    periodData.find((p) => p.started && !p.ended) || periodData[periodData.length - 1];
  const showQuarterSkeleton = !detail && (finished || live);
  const broadcastList = detail?.fixture.broadcasts || summary?.broadcasts || [];
  const broadcast = !finished
    ? broadcastList.find((b) => b?.broadcaster && b.broadcaster.trim()) || null
    : null;
  const broadcasterName = broadcast?.broadcaster?.trim() || '';
  const isOrf = /^orf\b/i.test(broadcasterName);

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
          {source.venue && (
            <>
              <span>·</span>
              <span>{source.venue}</span>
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
                <span className="hero-status">{msg('Final', 'Ende')}</span>
                <span className="hero-substatus">{date}</span>
              </>
            ) : (
              <>
                <span className="hero-status">{time || msg('TBD', 'Offen')}</span>
                <span className="hero-substatus">{date}</span>
              </>
            )}
            {hasScores && (finished || live) && onShareFinalCard && (
              <button
                type="button"
                className="hero-share-card-btn"
                onClick={onShareFinalCard}
                title={
                  finished
                    ? msg('Share Final Graphic', 'Ergebnis-Grafik teilen')
                    : msg('Share Score Graphic', 'Spielstand-Grafik teilen')
                }
                aria-label={
                  finished
                    ? msg('Share Final Graphic', 'Ergebnis-Grafik teilen')
                    : msg('Share Score Graphic', 'Spielstand-Grafik teilen')
                }
              >
                <ImageIcon size={13} aria-hidden="true" />
              </button>
            )}
            {broadcast &&
              (broadcast.broadcastURL ? (
                <a
                  href={broadcast.broadcastURL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`broadcast-badge link hero-broadcast-badge ${isOrf ? 'orf' : ''}`}
                  title={`Watch on ${broadcasterName}`}
                >
                  <Tv size={10} aria-hidden="true" />
                  {broadcasterName}
                </a>
              ) : (
                <span
                  className={`broadcast-badge hero-broadcast-badge ${isOrf ? 'orf' : ''}`}
                >
                  <Tv size={10} aria-hidden="true" />
                  {broadcasterName}
                </span>
              ))}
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
        {periodData.length > 0 && home && away ? (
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
        ) : showQuarterSkeleton ? (
          <div className="hero-quarters" aria-hidden="true">
            {Array.from({ length: 4 }).map((_, i) => (
              <span
                key={i}
                className="skeleton"
                style={{ width: 58, height: 19, borderRadius: 6 }}
              />
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}

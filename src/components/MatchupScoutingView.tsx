import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, ChevronDown, Flame, Info, RefreshCw } from 'lucide-react';
import { formatDateTimeBadge } from '../api';
import { useI18n } from '../i18n';
import {
  loadMatchupReport, parseFiniteScore, REGION_FLOOR_PPS, shortTeamTag,
  type MatchupHeaderContext, type MatchupReport,
} from '../matchupScouting';
import {
  fetchServerLeagueBaselineSnapshot, isSnapshotMatching, readCachedBaselineSnapshot,
} from '../seasonShots';
import type { LeagueBaselineSnapshot } from '../shotZones';
import { computeLeagueTeamAnalytics } from '../teamAnalytics';
import { MatchupBrief } from './MatchupBrief';
import type { ViewMetaOverride } from '../metadata';
import type { Competitor } from '../types';
import { ShareButton } from './ShareButton';
import './matchupScouting.css';

interface Props {
  leagueKey: string;
  websiteId: string;
  seasonId?: string;
  leagueName: string;
  leagueShortName: string;
  fixtureId: string;
  selectedTeamId: string | null;
  serverBaselineSnapshot?: LeagueBaselineSnapshot | null;
  onSelectTeam: (id: string, seasonId: string) => void;
  onBack: () => void;
  onOpenTeamScouting: (id: string, seasonId: string) => void;
  onOpenPerson: (personId: string, seasonId: string) => void;
  onOpenEvidence: (fixtureId: string, seasonId: string) => void;
  onMetaChange: (meta: ViewMetaOverride) => void;
}

const when = (time?: string | null) => {
  const { date, time: clock } = formatDateTimeBadge(time);
  return [date, clock].filter(Boolean).join(' · ');
};

function TeamMark({ team }: { team: Competitor }) {
  return <span aria-hidden="true" className="matchup-team-mark">
    {team.logo ? <img src={team.logo} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : null}
    <span>{shortTeamTag(team).slice(0, 3).toUpperCase()}</span>
  </span>;
}

export function ScoutMatchupPill({ onClick, label, subtle = false }: { onClick: () => void; label?: string; subtle?: boolean }) {
  const { msg } = useI18n();
  return <button type="button" className={`scout-matchup-pill${subtle ? ' subtle' : ''}`} onClick={onClick}><Flame size={13} /> {label || msg('Scout Matchup', 'Matchup-Scouting')} <ArrowUpRight size={12} /></button>;
}

function MatchupLoadingBody({
  progress, rechecking,
}: {
  progress: { done: number; total: number; cached: number };
  rechecking: boolean;
}) {
  const remaining = Math.max(0, progress.total - progress.done);
  const subtitle = progress.total > 0 && progress.cached > 0
    ? remaining > 0
      ? `${progress.cached} loaded from verified cache · fetching ${remaining} remaining…`
      : `Loaded ${progress.cached} verified games from cache. Assembling report…`
    : 'Reading completed fixtures before tip-off. Both teams are loaded together.';
  const pctWidth = progress.total ? `${Math.max(8, (progress.done / progress.total) * 100)}%` : '18%';

  return <div className="matchup-loading-stack">
    <div className="card matchup-progress-card" role="status" aria-live="polite">
      <div className="matchup-progress-top">
        <span className="matchup-kicker">
          <Flame size={14} /> {rechecking ? 'RECHECKING PRIOR GAMES' : 'BUILDING YOUR REPORT'}
        </span>
        {progress.total > 0 && (
          <span className="matchup-progress-count">{progress.done}/{progress.total} games</span>
        )}
      </div>
      <h2>{progress.total ? `Reviewing prior games · ${progress.done}/${progress.total}` : 'Finding the teams and season…'}</h2>
      <p>{subtitle}</p>
      <div className="matchup-loading-bar">
        <i style={{ width: pctWidth }} />
      </div>
    </div>

    <div className="matchup-skeleton-wrap" aria-hidden="true">
      <div className="mb-paper matchup-skel-paper">
        <div className="skeleton" style={{ width: 120, height: 11, borderRadius: 4 }} />
        <div className="skeleton" style={{ width: 210, height: 28, borderRadius: 7, marginTop: 8 }} />
        <div className="matchup-skel-keys">
          {[0, 1, 2].map((i) => (
            <div key={i} className="matchup-skel-key">
              <div className="skeleton" style={{ width: 88, height: 14, borderRadius: 5 }} />
              <div className="skeleton" style={{ width: '78%', height: 19, borderRadius: 6 }} />
              <div className="skeleton" style={{ width: '94%', height: 12, borderRadius: 4 }} />
              <div className="skeleton" style={{ width: '68%', height: 12, borderRadius: 4 }} />
            </div>
          ))}
        </div>
      </div>

      <div className="mb-study-grid">
        <div className="mb-study-panel matchup-skel-panel">
          <div className="skeleton" style={{ width: 140, height: 11, borderRadius: 4 }} />
          <div className="skeleton" style={{ width: 180, height: 22, borderRadius: 6, marginTop: 6 }} />
          <div className="matchup-skel-courts">
            <div className="skeleton matchup-skel-court" />
            <div className="skeleton matchup-skel-court" />
          </div>
        </div>
        <div className="mb-study-panel matchup-skel-panel">
          <div className="skeleton" style={{ width: 110, height: 11, borderRadius: 4 }} />
          <div className="skeleton" style={{ width: 165, height: 22, borderRadius: 6, marginTop: 6 }} />
          <div className="matchup-skel-players">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="skeleton matchup-skel-player" />
            ))}
          </div>
          <div className="skeleton matchup-skel-court" style={{ marginTop: 12 }} />
        </div>
      </div>
    </div>
  </div>;
}

export function MatchupScoutingView({
  leagueKey, websiteId, seasonId, leagueName, leagueShortName, fixtureId, selectedTeamId,
  serverBaselineSnapshot, onSelectTeam, onBack, onOpenTeamScouting, onOpenPerson, onOpenEvidence, onMetaChange,
}: Props) {
  const [report, setReport] = useState<MatchupReport | null>(null);
  const [headerContext, setHeaderContext] = useState<MatchupHeaderContext | null>(null);
  const [baselineSnap, setBaselineSnap] = useState<LeagueBaselineSnapshot | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState({ done: 0, total: 0, cached: 0 });
  const [revision, setRevision] = useState(0);
  const { lang, setLang, msg } = useI18n();

  // Clear header context immediately only when the route scope itself changes;
  // preserve it during in-place "Recheck data" reloads so the masthead never flashes.
  useEffect(() => {
    setHeaderContext(null);
  }, [websiteId, seasonId, fixtureId]);

  useEffect(() => {
    const signal = { cancelled: false };
    setReport(null);
    setError('');
    setLoading(true);
    setProgress({ done: 0, total: 0, cached: 0 });
    loadMatchupReport({
      websiteId, seasonId, fixtureId, signal, force: revision > 0,
      onContext: (ctx) => { if (!signal.cancelled) setHeaderContext(ctx); },
      onProgress: (done, total, cached = 0) => { if (!signal.cancelled) setProgress({ done, total, cached }); },
    })
      .then((data) => { if (!signal.cancelled) setReport(data); })
      .catch((err) => { if (!signal.cancelled) setError(err instanceof Error ? err.message : 'Could not load matchup history.'); })
      .finally(() => { if (!signal.cancelled) setLoading(false); });
    return () => { signal.cancelled = true; };
  }, [websiteId, seasonId, fixtureId, revision]);

  // Until the loader resolves the canonical scope we intentionally render no stale team.
  const current = report?.fixture.fixtureId === fixtureId ? report : null;
  const activeContext = headerContext?.fixture.fixtureId === fixtureId ? headerContext : null;
  const headerFixture = current?.fixture || activeContext?.fixture || null;
  const headerSeasonId = current?.seasonId || activeContext?.seasonId || null;
  const headerHistorical = current ? current.historical : Boolean(activeContext?.historical);
  const headerTeams: [Competitor, Competitor] | null = current
    ? [current.teams[0].team, current.teams[1].team]
    : activeContext?.teams || null;
  const selectedHeaderTeam = headerTeams?.find((t) => t.entityId === selectedTeamId) || headerTeams?.[0] || null;

  const own = current?.teams.find((team) => team.team.entityId === selectedTeamId) || current?.teams[0];
  const opp = own && current?.teams.find((team) => team.team.entityId !== own.team.entityId);

  // Load league-wide box-score Four Factors strictly for upcoming (non-historical) matchups,
  // because the season-to-date baseline snapshot would leak future games on historical previews.
  const canUseSeasonBoxContext = Boolean(headerSeasonId) && !headerHistorical && Boolean(headerFixture);
  useEffect(() => {
    if (!canUseSeasonBoxContext || !headerSeasonId) {
      setBaselineSnap(null);
      return;
    }
    let active = true;
    const warm = isSnapshotMatching(serverBaselineSnapshot, websiteId, headerSeasonId)
      ? serverBaselineSnapshot
      : readCachedBaselineSnapshot(websiteId, headerSeasonId);
    const matchedWarm = isSnapshotMatching(warm, websiteId, headerSeasonId) ? warm : null;
    setBaselineSnap(matchedWarm);

    fetchServerLeagueBaselineSnapshot({
      leagueKey,
      websiteId,
      seasonId: headerSeasonId,
    }).then((snap) => {
      if (active && isSnapshotMatching(snap, websiteId, headerSeasonId)) {
        setBaselineSnap(snap);
      }
    });
    return () => { active = false; };
  }, [canUseSeasonBoxContext, leagueKey, websiteId, headerSeasonId, serverBaselineSnapshot]);

  const leagueAnalytics = useMemo(() => {
    if (!canUseSeasonBoxContext || !headerSeasonId) return null;
    return computeLeagueTeamAnalytics(baselineSnap, { websiteId, seasonId: headerSeasonId });
  }, [canUseSeasonBoxContext, baselineSnap, websiteId, headerSeasonId]);

  useEffect(() => {
    if (!headerTeams) return;
    const [home, away] = headerTeams;
    onMetaChange({
      entityName: `${home.name} vs ${away.name}`,
      description: `Pre-game matchup scouting for ${home.name} vs ${away.name}. Scoring threats, shot tendencies, and observed shot allowances from prior games.`,
    });
  }, [headerTeams, selectedTeamId, onMetaChange]);

  const evidence = useRef<HTMLDetailsElement>(null);
  const partial = current?.teams.some((team) => team.tracked !== team.eligible) || Boolean(current?.unknownDateGames);
  const shareUrl = new URL(window.location.href);
  if (headerSeasonId) shareUrl.searchParams.set('season', headerSeasonId);
  if (selectedHeaderTeam) shareUrl.searchParams.set('team', selectedHeaderTeam.entityId);
  const shareTitle = headerTeams ? `${headerTeams[0].name} vs ${headerTeams[1].name} — Matchup Scouting` : 'Matchup Scouting';

  return <div className="matchup-workspace">
    <header className="matchup-header">
      <div className="matchup-tools">
        <button type="button" className="matchup-back" onClick={onBack}>
          <ArrowLeft size={16} /> {msg('Close report', 'Bericht schließen')}
        </button>
        <span className="matchup-brand">
          <Flame size={14} /> {leagueShortName} / {msg('MATCHUP SCOUTING', 'MATCHUP-SCOUTING')}
        </span>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <div className="lang-toggle" role="group" aria-label={msg('Language', 'Sprache')}>
            <button
              type="button"
              className={`lang-toggle-btn ${lang === 'de' ? 'active' : ''}`}
              aria-pressed={lang === 'de'}
              onClick={() => setLang('de')}
            >
              DE
            </button>
            <button
              type="button"
              className={`lang-toggle-btn ${lang === 'en' ? 'active' : ''}`}
              aria-pressed={lang === 'en'}
              onClick={() => setLang('en')}
            >
              EN
            </button>
          </div>
          <ShareButton shareTitle={shareTitle} shareText={shareTitle} url={shareUrl.toString()} />
        </div>
      </div>
      <div className="matchup-context">
        <div className="matchup-identity">
          {headerFixture && headerTeams ? <>
            <h1 className="matchup-fixture">
              <span className={selectedHeaderTeam && headerTeams[0].entityId === selectedHeaderTeam.entityId ? 'is-own' : ''}>
                <TeamMark team={headerTeams[0]} />{headerTeams[0].name}
              </span>
              <small>vs</small>
              <span className={selectedHeaderTeam && headerTeams[1].entityId === selectedHeaderTeam.entityId ? 'is-own' : ''}>
                <TeamMark team={headerTeams[1]} />{headerTeams[1].name}
              </span>
            </h1>
            <div className="matchup-fixture-text">
              {when(headerFixture.startTimeUTC || headerFixture.startTimeLocal)}
              {headerFixture.venue ? ` · ${headerFixture.venue}` : ''}
              {headerHistorical ? ' · Historical pre-game view' : ''}
            </div>
          </> : loading ? (
            <div className="matchup-header-skel" aria-label={`Loading ${leagueName} matchup`}>
              <span className="skeleton" style={{ width: 'min(320px, 72vw)', height: 24, borderRadius: 6, display: 'block' }} />
              <span className="skeleton" style={{ width: 'min(190px, 48vw)', height: 12, borderRadius: 4, display: 'block', marginTop: 7 }} />
            </div>
          ) : <h1>{leagueName} scouting</h1>}
        </div>
        {headerTeams && headerSeasonId && selectedHeaderTeam && (
          <div className="matchup-perspective">
            <span>Prepare as</span>
            <div className="mb-toggle" role="group" aria-label="Your team">
              {headerTeams.map((team) => (
                <button
                  type="button"
                  key={team.entityId}
                  aria-pressed={team.entityId === selectedHeaderTeam.entityId}
                  aria-label={`Prepare as ${team.name}`}
                  onClick={() => onSelectTeam(team.entityId, headerSeasonId)}
                >
                  {shortTeamTag(team)}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </header>

    <main className="matchup-main">
      {loading ? (
        <MatchupLoadingBody progress={progress} rechecking={revision > 0} />
      ) : error || !current || !own || !opp ? (
        <div className="card matchup-empty" role="alert">
          <Info size={25} />
          <h2>Matchup not available</h2>
          <p>{error || 'No verified fixture was returned.'}</p>
          <button className="secondary-btn" type="button" onClick={() => setRevision((n) => n + 1)}>
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      ) : <>
        <MatchupBrief
          key={`${own.team.entityId}:${current.fixture.fixtureId}`}
          own={own}
          opp={opp}
          partial={Boolean(partial)}
          historical={current.historical}
          unknownDateGames={current.unknownDateGames}
          leagueShortName={leagueShortName}
          leagueAnalytics={leagueAnalytics}
          openTeam={() => onOpenTeamScouting(opp.team.entityId, current.seasonId)}
          openPerson={(personId) => onOpenPerson(personId, current.seasonId)}
          openFixture={(id) => onOpenEvidence(id, current.seasonId)}
          openEvidence={() => {
            if (evidence.current) {
              evidence.current.open = true;
              evidence.current.querySelector('summary')?.focus({ preventScroll: true });
              evidence.current.scrollIntoView({ block: 'start' });
            }
          }}
        />

        <div className="card matchup-evidence">
          <details ref={evidence}>
            <summary>
              <span>
                <Info size={15} /> Games and methodology
                <span className="matchup-evidence-sub">Verified sources · limitations</span>
              </span>
              <ChevronDown size={16} />
            </summary>

            <div className="matchup-evidence-explain">
              {partial && (
                <p>
                  <b>Partial coverage.</b> Only games with usable two-sided shot data are included.{' '}
                  {current.unknownDateGames > 0 && <>{current.unknownDateGames} final game(s) had no verified date.</>}
                </p>
              )}
              <p>
                Data from the selected competition and season, strictly before the evidence cutoff. Shot counts include only located field goals with known outcomes; free throws, turnovers and lineup/context are not modeled. A usable game needs all regulation periods, at least ten mapped attempts per side and ≥75% of recorded field-goal attempts mapped. An official FGA check is applied when box-score totals are available. This cannot prove complete play-by-play.
              </p>
              <p>
                Review priorities require ≥3 usable games and ≥60% game coverage for each team in the selected window. Shot-zone priorities evaluate five tactical areas (Restricted Area, Non-RA Paint, Mid-range, Corner 3s, Above-the-break 3s; falling back to 3 macro regions on smaller samples) above each zone’s attempt, share, and efficiency floor (macro floors: Paint ≥{REGION_FLOOR_PPS.paint.toFixed(2)}, 3PT ≥{REGION_FLOOR_PPS.three.toFixed(2)}, Mid-range ≥{REGION_FLOOR_PPS.mid.toFixed(2)} FG pts/shot), ranked by excess over baseline efficiency and relative share. On upcoming full-season previews with ≥4 league teams box-tracked, non-shooting Four Factors mismatches (Turnovers, Offensive Glass, Free-Throw Rate) in opposite league tiers compete on the same scale. These are conservative descriptive screening rules, not statistical guarantees. For past fixtures, games starting within four hours of tip-off are excluded because exact completion times are unavailable.
              </p>
            </div>

            <div className="matchup-evidence-grid">
              {[own, opp].map((data) => (
                <div key={data.team.entityId}>
                  <div className="matchup-evidence-team">
                    <strong>{data.team.name}</strong>
                    <button type="button" onClick={() => onOpenTeamScouting(data.team.entityId, current.seasonId)}>
                      Full-season scouting <ArrowUpRight size={12} />
                    </button>
                  </div>
                  <p>
                    {data.tracked}/{data.eligible} prior games usable · {data.offense.attempts} mapped field-goal attempts.{' '}
                    {data.boxReconciled}/{data.tracked} usable games had official FGA totals available. Full-season links are not limited to this preview’s cutoff.
                  </p>
                  {data.evidence.length ? [...data.evidence].reverse().map((g) => {
                    const self = g.fixture.competitors.find((c) => c.entityId === data.team.entityId);
                    const other = g.fixture.competitors.find((c) => c.entityId !== data.team.entityId);
                    const selfScore = parseFiniteScore(self?.score);
                    const otherScore = parseFiniteScore(other?.score);
                    const hasScore = selfScore != null && otherScore != null;
                    const outcome = hasScore && selfScore !== otherScore ? (selfScore > otherScore ? 'W' : 'L') : null;
                    const statusText = g.status === 'usable'
                      ? 'Used'
                      : g.reason || (g.status === 'failed' ? 'Unavailable / rejected' : g.status === 'partial' ? 'Partial · excluded' : 'No mapped shots');
                    return <button
                      className="matchup-evidence-game"
                      type="button"
                      key={g.fixture.fixtureId}
                      onClick={() => onOpenEvidence(g.fixture.fixtureId, current.seasonId)}
                    >
                      <span className="matchup-evidence-game-left">
                        <span className="matchup-evidence-opp">
                          {outcome && <b className={`mb-wl-badge ${outcome === 'W' ? 'w' : 'l'}`}>{outcome}</b>}
                          <strong>{self?.isHome ? 'vs' : '@'} {other?.name || 'Opponent'}</strong>
                          {hasScore && <em className="matchup-evidence-score">{selfScore}–{otherScore}</em>}
                        </span>
                        <small>{when(g.fixture.startTimeUTC || g.fixture.startTimeLocal)}</small>
                      </span>
                      <span className={`matchup-evidence-status ${g.status === 'usable' ? 'used' : g.status === 'partial' ? 'warn' : ''}`}>
                        {statusText}
                        <small>{g.mapped[data.team.entityId] ?? 0}/{g.recorded[data.team.entityId] ?? 0} mapped</small>
                      </span>
                      <ArrowUpRight size={13} />
                    </button>;
                  }) : <p>No eligible prior games in the returned schedule.</p>}
                </div>
              ))}
            </div>
          </details>
        </div>

        <footer className="matchup-footer">
          <Info size={15} />
          <span>Historical observations for film and game preparation, not predictions or measured defensive tactics.</span>
          <button type="button" onClick={() => setRevision((n) => n + 1)}>
            <RefreshCw size={13} /> Recheck data
          </button>
        </footer>
      </>}
    </main>
  </div>;
}

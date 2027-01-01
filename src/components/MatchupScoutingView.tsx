import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowUpRight, ChevronDown, Crosshair, Flame, Shield, Target, UsersRound, RefreshCw, Info } from 'lucide-react';
import { formatDateTimeBadge } from '../api';
import {
  chooseReviewArea, hasMatchupEvidence, loadMatchupReport, MATCHUP_REGIONS,
  qualifiedThreats, type MatchupReport, type MatchupTeam, type PlayerThreat, type ShotCounts,
} from '../matchupScouting';
import { FIBA_ZONES, classifyShotZone, type NormalizedShot } from '../shotZones';
import type { ViewMetaOverride } from '../metadata';
import type { Competitor } from '../types';
import { ShareButton } from './ShareButton';
import './matchupScouting.css';

interface Props {
  websiteId: string;
  seasonId?: string;
  leagueName: string;
  leagueShortName: string;
  fixtureId: string;
  selectedTeamId: string | null;
  onSelectTeam: (id: string, seasonId: string) => void;
  onBack: () => void;
  onOpenTeamScouting: (id: string, seasonId: string) => void;
  onOpenEvidence: (fixtureId: string, seasonId: string) => void;
  onMetaChange: (meta: ViewMetaOverride) => void;
}

const pct = (share: number) => `${Math.round(share * 100)}%`;
const pps = (count: ShotCounts) => count.pps == null ? '—' : count.pps.toFixed(2);
const fg = (count: ShotCounts) => count.attempts ? `${count.made}/${count.attempts} FG` : 'No attempts';
const code = (team: Competitor) => team.code || team.name;
const when = (time?: string | null) => {
  const { date, time: clock } = formatDateTimeBadge(time);
  return [date, clock].filter(Boolean).join(' · ');
};

function TeamMark({ team, small = false }: { team: Competitor; small?: boolean }) {
  return <span aria-hidden="true" className={`matchup-team-mark${small ? ' small' : ''}`}>
    {team.logo ? <img src={team.logo} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : null}
    <span>{(team.code || team.name).slice(0, small ? 2 : 3).toUpperCase()}</span>
  </span>;
}

export function ScoutMatchupPill({ onClick }: { onClick: () => void }) {
  return <button type="button" className="scout-matchup-pill" onClick={onClick}><Flame size={13} /> Scout Matchup <ArrowUpRight size={12} /></button>;
}

function ShotShareCourt({ shots }: { shots: NormalizedShot[] }) {
  const counts = new Map<string, number>();
  for (const shot of shots) {
    const zone = classifyShotZone(shot);
    counts.set(zone, (counts.get(zone) ?? 0) + 1);
  }
  return <svg viewBox="0 0 150 140" aria-label="Shot attempt distribution on a half court" role="img" className="matchup-player-court">
    <rect x="1" y="1" width="148" height="138" rx="3" fill="#14171f" stroke="#424751" />
    {FIBA_ZONES.map((z) => {
      const n = counts.get(z.id) ?? 0;
      const opacity = n ? 0.18 + Math.min(0.75, n / Math.max(1, shots.length) * 1.25) : 0;
      return <path key={z.id} d={z.path} fill={`rgba(249,115,22,${opacity})`} stroke="#424751" strokeWidth="0.7" />;
    })}
    <path d="M50.5 1V58H99.5V1M65 11H85M75 11V12M9 29.9A67.5 67.5 0 0 0 141 29.9M9 1V29.9M141 1V29.9" fill="none" stroke="#777b84" strokeWidth="0.8" />
    <circle cx="75" cy="15.75" r="2.25" fill="none" stroke="#e5e7eb" strokeWidth="0.9" />
  </svg>;
}

function PlayerRow({ player, team }: { player: PlayerThreat; team: MatchupTeam }) {
  const top = [...MATCHUP_REGIONS].sort((a, b) => player.profile.regions[b.id].attempts - player.profile.regions[a.id].attempts)[0];
  const region = player.profile.regions[top.id];
  const share = player.profile.attempts / Math.max(1, team.offense.attempts);
  return <article className="matchup-threat">
    <div className="matchup-threat-head">
      <span className="matchup-jersey">{player.bib ? `#${player.bib}` : <UsersRound size={15} />}</span>
      <div className="matchup-threat-name"><strong>{player.name}</strong><span>{player.games} games with player shots · {fg(player.profile)}</span></div>
      <div className="matchup-threat-points"><strong>{player.profile.points}</strong><span>FG POINTS</span></div>
    </div>
    <div className="matchup-threat-body">
      <ShotShareCourt shots={player.shots} />
      <div>
        <div className="matchup-threat-diet" title="Share of this player's mapped attempts">
          {MATCHUP_REGIONS.map(({ id, short }) => <span key={id}><b>{pct(player.profile.regions[id].share)}</b><small>{short}</small></span>)}
        </div>
        <div className="matchup-threat-note">Most looks: <strong>{top.label}</strong> · {fg(region)}<br /><span>{pct(share)} of team mapped attempts · {pps(player.profile)} pts/shot</span></div>
      </div>
    </div>
  </article>;
}

function CoverageTile({ data, isOwn }: { data: MatchupTeam; isOwn: boolean }) {
  return <div className="matchup-coverage-tile">
    <TeamMark team={data.team} small />
    <div><strong>{isOwn ? 'Your team' : 'Opponent'}</strong><span className="matchup-coverage-detail"><span>{data.tracked} / {data.eligible} prior games usable</span><span className="matchup-coverage-separator"> · </span><span>{data.offense.attempts} mapped FGA</span></span></div>
    {hasMatchupEvidence(data) ? <span className="matchup-status-tag ready">Usable sample</span> : <span className="matchup-status-tag caution">Limited sample</span>}
  </div>;
}

function ComparisonColumn({ attack, defense, type }: { attack: MatchupTeam; defense: MatchupTeam; type: 'defend' | 'attack' }) {
  const focus = chooseReviewArea(attack, defense);
  const target = MATCHUP_REGIONS.find((zone) => zone.id === focus);
  const strong = hasMatchupEvidence(attack) && hasMatchupEvidence(defense);
  const typeLabel = type === 'defend' ? '02' : '03';
  const heading = type === 'defend' ? 'What to take away' : 'Where to attack';
  return <section className={`card matchup-section matchup-comparison ${type}`} aria-label={heading}>
    <header className="matchup-section-heading">
      <span className="matchup-section-icon">{type === 'defend' ? <Shield size={20} /> : <Target size={20} />}</span>
      <div><span className="matchup-kicker">{typeLabel} / {type === 'defend' ? 'DEFEND' : 'ATTACK'}</span><h2>{heading}</h2></div>
    </header>
    <p className="matchup-section-caption">{type === 'defend' ? `${code(attack.team)}'s offense vs shots your defense has allowed.` : `Your offense vs shots ${code(defense.team)} has allowed.`}</p>
    <div className="matchup-focus">
      <div className="matchup-kicker"><Crosshair size={13} /> {target ? 'Film review priority' : 'No clear review priority'}</div>
      {target ? <>
        <h3>{target.label}</h3>
        <p>{code(attack.team)} made {fg(attack.offense.regions[target.id]).replace(' FG', '')} here; {code(defense.team)} allowed {fg(defense.allowed.regions[target.id]).replace(' FG', '')}. {type === 'defend' ? 'Review how these looks were created.' : 'Review how to create looks in this area.'}</p>
        <div className="matchup-focus-metrics"><span><strong>{pct(attack.offense.regions[target.id].share)}</strong><small>of offense attempts</small></span><span><strong>{pps(defense.allowed.regions[target.id])}</strong><small>FG pts/shot allowed</small></span></div>
      </> : <p>{strong ? 'No area meets both the volume and scoring screen. Use the observed splits below rather than forcing a priority.' : 'At least three usable games per team and sufficient coverage are needed for paired takeaways.'}</p>}
    </div>
    <div className="matchup-table-key"><span><i className="offense-dot" /> {code(attack.team)} offense</span><span><i className="allowed-dot" /> {code(defense.team)} allowed</span></div>
    <div className="matchup-zone-list">
      {MATCHUP_REGIONS.map(({ id, label }) => {
        const a = attack.offense.regions[id], d = defense.allowed.regions[id];
        return <article className={`matchup-zone-row${focus === id ? ' selected' : ''}`} key={id}>
          <div className="matchup-zone-title"><strong>{label}</strong>{focus === id && <span>Review first</span>}</div>
          <div className="matchup-zone-values">
            <div className="matchup-zone-stat"><strong>{pps(a)}</strong><span>{fg(a)}</span><div className="matchup-bar"><i style={{ width: `${a.share * 100}%` }} /></div><small>{a.attempts ? `${pct(a.share)} of attempts` : '—'}</small></div>
            <div className="matchup-zone-stat"><strong>{pps(d)}</strong><span>{fg(d)}</span><div className="matchup-bar"><i style={{ width: `${d.share * 100}%` }} /></div><small>{d.attempts ? `${pct(d.share)} of attempts` : '—'}</small></div>
          </div>
        </article>;
      })}
    </div>
    <p className="matchup-metric-explain">Large value = field-goal points per shot. Bars = share of mapped attempts, not predicted scoring.</p>
  </section>;
}

export function MatchupScoutingView({
  websiteId, seasonId, leagueName, leagueShortName, fixtureId, selectedTeamId,
  onSelectTeam, onBack, onOpenTeamScouting, onOpenEvidence, onMetaChange,
}: Props) {
  const [report, setReport] = useState<MatchupReport | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const signal = { cancelled: false };
    setReport(null);
    setError('');
    setLoading(true);
    setProgress({ done: 0, total: 0 });
    loadMatchupReport({
      websiteId, seasonId, fixtureId, signal, force: revision > 0,
      onProgress: (done, total) => { if (!signal.cancelled) setProgress({ done, total }); },
    }).then((data) => { if (!signal.cancelled) setReport(data); })
      .catch((err) => { if (!signal.cancelled) setError(err instanceof Error ? err.message : 'Could not load matchup history.'); })
      .finally(() => { if (!signal.cancelled) setLoading(false); });
    return () => { signal.cancelled = true; };
  }, [websiteId, seasonId, fixtureId, revision]);
  // Until the loader resolves the canonical scope we intentionally render no stale team.
  const current = report?.fixture.fixtureId === fixtureId ? report : null;
  const own = current?.teams.find((team) => team.team.entityId === selectedTeamId) || current?.teams[0];
  const opp = own && current?.teams.find((team) => team.team.entityId !== own.team.entityId);
  useEffect(() => {
    if (!current) return;
    const [home, away] = current.teams;
    onMetaChange({
      entityName: `${home.team.name} vs ${away.team.name}`,
      description: `Pre-game matchup scouting for ${home.team.name} vs ${away.team.name}. Scoring threats, shot tendencies, and observed shot allowances from prior games.`,
    });
  }, [current, selectedTeamId, onMetaChange]);

  const threats = opp ? qualifiedThreats(opp) : [];
  const fallbackThreats = opp ? opp.players.filter((player) => player.profile.attempts > 0).slice(0, 3) : [];
  const partial = current?.teams.some((team) => team.tracked !== team.eligible) || Boolean(current?.unknownDateGames);
  const shareUrl = new URL(window.location.href);
  if (current) shareUrl.searchParams.set('season', current.seasonId);
  if (own) shareUrl.searchParams.set('team', own.team.entityId);
  const shareTitle = current ? `${current.teams[0].team.name} vs ${current.teams[1].team.name} — Matchup Scouting` : 'Matchup Scouting';
  return <div className="matchup-workspace">
    <header className="matchup-hero hero-wrap">
      <div className="matchup-hero-glow" />
      <div className="matchup-topline">
        <button type="button" className="matchup-back" onClick={onBack}><ArrowLeft size={17} /> Close report</button>
        <span className="matchup-brand"><Flame size={14} /> {leagueShortName} / SCOUTING</span>
        <ShareButton shareTitle={shareTitle} shareText={shareTitle} url={shareUrl.toString()} />
      </div>
      <div className="matchup-hero-main">
        <div><span className="matchup-kicker">GAME PREPARATION / {current?.historical ? 'HISTORICAL PRE-GAME VIEW' : 'PRE-GAME'}</span><h1>Matchup Scouting</h1>
          {current ? <div className="matchup-fixture"><TeamMark team={current.teams[0].team} /><strong>{current.teams[0].team.name}</strong><span className="matchup-vs">VS</span><TeamMark team={current.teams[1].team} /><strong>{current.teams[1].team.name}</strong></div> : <div className="matchup-fixture-text">{leagueName} · {loading ? 'Locating fixture…' : 'Fixture unavailable'}</div>}
          {current && <div className="matchup-fixture-text">{when(current.fixture.startTimeUTC || current.fixture.startTimeLocal)}{current.fixture.venue ? ` · ${current.fixture.venue}` : ''}</div>}
        </div>
        {current && own && <div className="matchup-perspective"><span>PREPARING AS</span><div role="group" aria-label="Your team">
          {current.teams.map((team) => <button key={team.team.entityId} type="button" aria-pressed={team.team.entityId === own.team.entityId} aria-label={`Prepare as ${team.team.name}`} onClick={() => onSelectTeam(team.team.entityId, current.seasonId)}><TeamMark team={team.team} small /> {code(team.team)}</button>)}
        </div></div>}
      </div>
    </header>
    <main className="matchup-main">
      {loading ? <div className="card matchup-empty" role="status"><span className="matchup-kicker"><Flame size={16}/> BUILDING YOUR REPORT</span><h2>{progress.total ? `Reviewing prior games · ${progress.done}/${progress.total}` : 'Finding the teams and season…'}</h2><p>Reading completed fixtures before tip-off. Both teams are loaded together.</p><div className="matchup-loading-bar"><i style={{ width: progress.total ? `${progress.done / progress.total * 100}%` : '18%' }} /></div></div> : error || !current || !own || !opp ? <div className="card matchup-empty" role="alert"><Info size={25} /><h2>Matchup not available</h2><p>{error || 'No verified fixture was returned.'}</p><button className="secondary-btn" type="button" onClick={() => setRevision((n) => n + 1)}><RefreshCw size={14} /> Retry</button></div> : <>
        <div className="matchup-strip">
          <div className="matchup-scope"><span className="matchup-kicker">EVIDENCE WINDOW</span><strong>Season to {current.historical ? 'tip-off' : 'today'}</strong><span>Completed games only · {leagueShortName}</span></div>
          <CoverageTile data={own} isOwn />
          <CoverageTile data={opp} isOwn={false} />
        </div>
        {partial && <div className="matchup-warning"><Info size={15} /><span>Partial coverage: games lacking usable two-sided shot data are excluded. {current.unknownDateGames ? `${current.unknownDateGames} final game(s) had no verified date. ` : ''}Review the source list below.</span></div>}
        <div className="matchup-grid">
          <section className="card matchup-section matchup-people" aria-label="Who to prepare for">
            <header className="matchup-section-heading"><span className="matchup-section-icon"><UsersRound size={20} /></span><div><span className="matchup-kicker">01 / PERSONNEL</span><h2>Who to prepare for</h2></div></header>
            <p className="matchup-section-caption">{code(opp.team)}'s highest tracked field-goal scorers. Brighter court zones = more attempts.</p>
            {threats.length ? <div className="matchup-players">{threats.map((player) => <PlayerRow key={player.id} player={player} team={opp} />)}</div> : <div className="matchup-no-threats"><strong>Not enough data to identify reliable priorities.</strong>{fallbackThreats.length > 0 && <><p>Observed field-goal points only:</p>{fallbackThreats.map((player) => <div key={player.id}><span>{player.name}</span><b>{player.profile.points} FG PTS · {fg(player.profile)}</b></div>)}</>}</div>}
            <div className="matchup-person-footer"><span>FG points exclude free throws. This is not a predicted lineup or official PPG.</span><button type="button" onClick={() => onOpenTeamScouting(opp.team.entityId, current.seasonId)}>Full team scouting <ArrowUpRight size={14} /></button></div>
          </section>
          <ComparisonColumn attack={opp} defense={own} type="defend" />
          <ComparisonColumn attack={own} defense={opp} type="attack" />
        </div>
        <div className="card matchup-evidence">
          <details>
            <summary><span><Info size={15}/> Games and methodology <span className="matchup-evidence-sub">Verified sources · limitations</span></span><ChevronDown size={16}/></summary>
            <div className="matchup-evidence-explain"><p>Data from the selected competition and season, strictly before the evidence cutoff. Shot counts include only located field goals with known outcomes; free throws, turnovers and lineup/context are not modeled. A usable game needs all regulation periods, at least ten mapped attempts per side and ≥75% of recorded field-goal attempts mapped. An official FGA check is applied when box-score totals are available. This cannot prove complete play-by-play.</p><p>Review priorities require ≥3 usable games and ≥60% game coverage for each team, ≥20 attempts per side in the area, ≥20% offense share and ≥1 FG point/shot for both offense and allowed shots. These are conservative descriptive screening rules, not statistical guarantees. For past fixtures, games starting within four hours of tip-off are excluded because exact completion times are unavailable.</p></div>
            <div className="matchup-evidence-grid">{[own, opp].map((data) => <div key={data.team.entityId}><div className="matchup-evidence-team"><strong>{data.team.name}</strong><button type="button" onClick={() => onOpenTeamScouting(data.team.entityId, current.seasonId)}>Full-season scouting <ArrowUpRight size={12}/></button></div><p>{data.boxReconciled}/{data.tracked} usable games had official FGA totals available. Full-season links are not limited to this preview's cutoff.</p>
              {data.evidence.length ? [...data.evidence].reverse().map((g) => {
                const other = g.fixture.competitors.find((c) => c.entityId !== data.team.entityId);
                const status = g.status === 'usable' ? 'Used' : g.status === 'failed' ? 'Unavailable / rejected' : g.status === 'partial' ? 'Partial · excluded' : 'No mapped shots';
                return <button className="matchup-evidence-game" type="button" key={g.fixture.fixtureId} onClick={() => onOpenEvidence(g.fixture.fixtureId, current.seasonId)}><span><strong>{other?.name || 'Opponent'}</strong><small>{when(g.fixture.startTimeUTC || g.fixture.startTimeLocal)}</small></span><span className={g.status === 'usable' ? 'used' : ''}>{status}<small>{g.mapped[data.team.entityId] ?? 0}/{g.recorded[data.team.entityId] ?? 0} mapped</small></span><ArrowUpRight size={13}/></button>;
              }) : <p>No eligible prior games in the returned schedule.</p>}
            </div>)}</div>
          </details>
        </div>
        <footer className="matchup-footer"><Info size={15} /><span>Historical observations for film and game preparation, not predictions or measured defensive tactics.</span><button type="button" onClick={() => setRevision((n) => n + 1)}><RefreshCw size={13}/> Recheck data</button></footer>
      </>}
    </main>
  </div>;
}

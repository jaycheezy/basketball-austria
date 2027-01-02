import { useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight, ArrowUpRight, ChevronDown, ChevronRight, ClipboardList, History, Info,
} from 'lucide-react';
import { formatDateTimeBadge } from '../api';
import {
  chooseReviewArea, chooseTacticalShotFocus, computeWingCornerSplit, extractHeadToHead,
  hasMatchupEvidence, MATCHUP_REGIONS, qualifiedThreats, sliceMatchupTeamWindow,
  type HeadToHeadMeeting, type MatchupTeam, type PlayerThreat, type RegionId, type TacticalZoneId,
} from '../matchupScouting';
import {
  areaText, buildMatchupBrief, buildTaleOfTheTape, efgPct, fgPct, leadingRange, pct, pps,
  selectTopFiveShooters, tag,
  type BriefFactorVisual, type BriefKey, type BriefSignalTone, type CourtSide as Side,
} from '../matchupBriefing';
import { FIBA_ZONES, type ZoneId } from '../shotZones';
import type { LeagueTeamAnalyticsSummary } from '../teamAnalytics';
import {
  CompactPlayerShotChart, MatchupCourts, PlayerShotMap, type CourtMode, type PlayerMapMode,
} from './MatchupCourts';
import { MatchupFourFactors } from './MatchupFourFactors';

type WindowMode = 'all' | 'last5';

function ShotBoard({
  own, opp, side, setSide, focusRegion, focusFibaZone, focusNonce,
}: {
  own: MatchupTeam;
  opp: MatchupTeam;
  side: Side;
  setSide: (s: Side) => void;
  focusRegion: RegionId | null;
  focusFibaZone: ZoneId | null;
  focusNonce: number;
}) {
  const [mode, setMode] = useState<CourtMode>('frequency');
  const a = side === 'defend' ? opp : own;
  const d = side === 'defend' ? own : opp;
  const area = chooseReviewArea(a, d);
  const tactical = chooseTacticalShotFocus(a, d);
  return <>
    <div className="mb-section-head">
      <div>
        <div className="mb-section-id">COURT STUDY · {side === 'defend' ? `DEFENDING ${tag(opp)}` : `ATTACKING ${tag(opp)}`}</div>
        <h2>Shot geography</h2>
      </div>
      <div role="group" aria-label="Court comparison" className="mb-toggle">
        {(['defend', 'attack'] as const).map((s) => (
          <button type="button" aria-pressed={side === s} key={s} onClick={() => setSide(s)}>
            {s === 'defend' ? 'Defense' : 'Attack'}
          </button>
        ))}
      </div>
    </div>
    <p className="mb-caption">
      Compare {tag(a)}’s shot selection with what {tag(d)} has conceded in the same pre-game evidence window.
    </p>
    {tactical ? (
      <p className="mb-focus-evidence">
        <b>{tactical.label}</b>
        {tag(a)} makes {fgPct(tactical.off)} ({tactical.off.made}/{tactical.off.attempts}), while opponents shoot {fgPct(tactical.all)} there against {tag(d)} ({tactical.all.made}/{tactical.all.attempts} · {pct(tactical.all.share)} of shots allowed).
      </p>
    ) : (
      <p className="mb-caption">No zone meets the evidence threshold for a review priority in this window.</p>
    )}
    <MatchupCourts
      key={`${a.team.entityId}:${d.team.entityId}:${a.eligible}:${d.eligible}`}
      a={a}
      d={d}
      area={area}
      mode={mode}
      setMode={setMode}
      focusRegion={focusRegion}
      focusFibaZone={focusFibaZone}
      focusNonce={focusNonce}
    />
  </>;
}

function MiniRegionCourt({
  area, tacticalZone, tone,
}: {
  area?: RegionId;
  tacticalZone?: TacticalZoneId | null;
  tone: BriefSignalTone;
}) {
  const palette = tone === 'hot'
    ? { fill: '#ef4444', stroke: '#fb923c', opacity: 0.46 }
    : tone === 'cool'
      ? { fill: '#38bdf8', stroke: '#60a5fa', opacity: 0.36 }
      : { fill: '#fb923c', stroke: '#fb923c', opacity: 0.38 };

  const rimPath = 'M 59 1 L 91 1 A 16 16 0 1 1 59 1 Z';
  const paintBox = 'M50.5 1H99.5V58H50.5Z';
  const midPath = 'M9 1H50.5V58H99.5V1H141V29.9A67.5 67.5 0 0 1 9 29.9Z';
  const cornerL = 'M1 1H9V29.9H1Z';
  const cornerR = 'M141 1H149V29.9H141Z';
  const arcThree = 'M1 29.9H9A67.5 67.5 0 0 0 141 29.9H149V139H1Z';
  const allThree = 'M1 1H9V29.9A67.5 67.5 0 0 0 141 29.9V1H149V139H1Z';

  return <svg viewBox="0 0 150 140" className={`mb-mini-court tone-${tone}`} aria-hidden="true">
    <rect x="1" y="1" width="148" height="138" rx="4" fill="#11141c" />
    {tacticalZone === 'rim' && (
      <path d={rimPath} fill={palette.fill} fillOpacity={palette.opacity} stroke={palette.stroke} strokeWidth="2.8" />
    )}
    {tacticalZone === 'short_paint' && <>
      <path d={paintBox} fill={palette.fill} fillOpacity={palette.opacity} stroke={palette.stroke} strokeWidth="2.4" />
      <path d={rimPath} fill="#11141c" stroke="#fff" strokeOpacity=".22" strokeWidth="1.2" />
    </>}
    {tacticalZone === 'corner_three' && <>
      <path d={cornerL} fill={palette.fill} fillOpacity={palette.opacity} stroke={palette.stroke} strokeWidth="2.8" />
      <path d={cornerR} fill={palette.fill} fillOpacity={palette.opacity} stroke={palette.stroke} strokeWidth="2.8" />
    </>}
    {tacticalZone === 'arc_three' && (
      <path d={arcThree} fill={palette.fill} fillOpacity={palette.opacity} stroke={palette.stroke} strokeWidth="2.6" />
    )}
    {(tacticalZone === 'mid' || (!tacticalZone && area === 'mid')) && (
      <path d={midPath} fill={palette.fill} fillOpacity={palette.opacity} stroke={palette.stroke} strokeWidth="2.6" />
    )}
    {!tacticalZone && area === 'paint' && (
      <path d={paintBox} fill={palette.fill} fillOpacity={palette.opacity} stroke={palette.stroke} strokeWidth="2.6" />
    )}
    {!tacticalZone && area === 'three' && (
      <path d={allThree} fill={palette.fill} fillOpacity={palette.opacity} stroke={palette.stroke} strokeWidth="2.6" />
    )}
    <g fill="none" stroke="#fff" strokeOpacity=".42" strokeWidth="1.45" strokeLinejoin="round">
      <path d="M1 1H149V139H1ZM50.5 1V58H99.5V1M9 1V29.9A67.5 67.5 0 0 0 141 29.9V1M57 58A18 18 0 0 0 93 58" />
      <circle cx="75" cy="15.75" r="3" />
    </g>
  </svg>;
}

function MiniFactorGauge({ factor, tone }: { factor: BriefFactorVisual; tone: BriefSignalTone }) {
  const code = factor.id === 'turnovers' ? 'TOV' : factor.id === 'rebounding' ? 'REB' : 'FT';
  const topW = Math.max(12, Math.min(100, factor.offPct));
  const botW = Math.max(12, Math.min(100, factor.defPct));
  const botColor = tone === 'hot' ? '#ef4444' : '#60a5fa';
  return <div className={`mb-mini-court mb-mini-factor tone-${tone}`} aria-hidden="true">
    <span className="mb-mini-factor-code">{code}</span>
    <div className="mb-mini-factor-bars">
      <div className="mb-mini-factor-track">
        <span className="mb-mini-factor-mid" />
        <i style={{ width: `${topW}%`, background: '#fb923c' }} />
      </div>
      <div className="mb-mini-factor-track">
        <span className="mb-mini-factor-mid" />
        <i style={{ width: `${botW}%`, background: botColor }} />
      </div>
    </div>
  </div>;
}

// Match the site’s existing player-portrait treatment; shot-feed media is optional and
// identity is already scoped in the verified report. Broken or unavailable images do not affect eligibility.
function PlayerPortrait({ player, size = 'sm' }: { player: PlayerThreat; size?: 'sm' | 'md' | 'lg' }) {
  const [failed, setFailed] = useState(false);
  const initials = player.name.trim().split(/\s+/).slice(0, 2).map((p) => p[0] || '').join('').toUpperCase();
  const sizeClass = size === 'lg' ? ' mb-portrait-large' : size === 'md' ? ' mb-portrait-medium' : '';
  return <span className={`mb-portrait games-leader-avatar-fallback${sizeClass}`} aria-hidden="true">
    <span>{initials || (player.bib ? '#' + player.bib : '?')}</span>
    {player.portraitUrl && !failed && (
      <img className="games-leader-avatar" src={player.portraitUrl} alt="" loading="lazy" onError={() => setFailed(true)} />
    )}
  </span>;
}

function FormDots({ form }: { form: Array<'W' | 'L'> }) {
  return (
    <span
      className="mb-form-dots"
      aria-label={`Last ${form.length} games, oldest to newest: ${form.join(' ')}`}
      title={`Last ${form.length} (oldest → newest): ${form.join(' ')}`}
    >
      {form.map((ch, idx) => (
        <span key={idx} className={`mb-form-dot ${ch === 'W' ? 'w' : 'l'}`} />
      ))}
    </span>
  );
}

function TeamSnapshot({ own, opp, windowMode }: { own: MatchupTeam; opp: MatchupTeam; windowMode: WindowMode }) {
  const tape = useMemo(() => buildTaleOfTheTape(own, opp), [own, opp]);
  return <section className="mb-snapshot" aria-label="Team snapshot">
    <div className="mb-snapshot-head">
      <span className="mb-section-id">PRE-GAME TALE OF THE TAPE</span>
      <span className="mb-snapshot-sub">{windowMode === 'last5' ? 'Last 5 prior games' : 'All prior games before tip-off'}</span>
    </div>

    {tape.atAGlance && (
      <div className="mb-tott-glance">
        <strong>At a glance:</strong>{' '}
        {tape.atAGlance.map((seg, idx) =>
          seg.emphasis
            ? <span key={idx} className={`mb-tott-em-${seg.emphasis}`}>{seg.text}</span>
            : <span key={idx}>{seg.text}</span>
        )}
      </div>
    )}

    <div className="mb-tott-teams">
      <div className="mb-tott-team own">
        <span className="mb-tott-ident">
          <span className="mb-role-pill own" title={tape.own.name}>YOU · {tape.own.tag}</span>
          <span className="mb-tott-team-name" title={tape.own.name}>{tape.own.name}</span>
        </span>
        {(tape.own.recordLabel || tape.own.streak || tape.own.recentForm.length > 0) && (
          <span className="mb-tott-meta">
            {tape.own.recordLabel && <strong className="mb-tott-rec">{tape.own.recordLabel}</strong>}
            {tape.own.streak && (
              <span className={`mb-streak-pill ${tape.own.streak.type === 'W' ? 'w' : 'l'}`}>
                {tape.own.streak.label}
              </span>
            )}
            {tape.own.recentForm.length > 0 && <FormDots form={tape.own.recentForm} />}
          </span>
        )}
      </div>

      <div className="mb-tott-team opp">
        {(tape.opp.recordLabel || tape.opp.streak || tape.opp.recentForm.length > 0) && (
          <span className="mb-tott-meta">
            {tape.opp.recentForm.length > 0 && <FormDots form={tape.opp.recentForm} />}
            {tape.opp.streak && (
              <span className={`mb-streak-pill ${tape.opp.streak.type === 'W' ? 'w' : 'l'}`}>
                {tape.opp.streak.label}
              </span>
            )}
            {tape.opp.recordLabel && <strong className="mb-tott-rec">{tape.opp.recordLabel}</strong>}
          </span>
        )}
        <span className="mb-tott-ident">
          <span className="mb-tott-team-name" title={tape.opp.name}>{tape.opp.name}</span>
          <span className="mb-role-pill opp" title={tape.opp.name}>OPP · {tape.opp.tag}</span>
        </span>
      </div>
    </div>

    <div className="mb-tott-rows">
      {tape.rows.map((row) => {
        const ownState = row.winner === 'own' ? 'win' : row.winner === 'opp' ? 'lose' : 'even';
        const oppState = row.winner === 'opp' ? 'win' : row.winner === 'own' ? 'lose' : 'even';
        return <div key={row.id} className="mb-tott-row">
          <div className="mb-tott-side own">
            <div className="mb-tott-track own" aria-hidden="true">
              {row.ownWidthPct > 0 && (
                <span className={`mb-tott-fill own ${ownState}`} style={{ width: `${row.ownWidthPct}%` }} />
              )}
            </div>
            <span className={`mb-tott-val ${ownState}`}>{row.ownDisplay}</span>
          </div>
          <div className="mb-tott-center">
            <span className="mb-tott-label">{row.label}</span>
            <span className="mb-tott-sub">{row.subtitle}</span>
          </div>
          <div className="mb-tott-side opp">
            <span className={`mb-tott-val ${oppState}`}>{row.oppDisplay}</span>
            <div className="mb-tott-track opp" aria-hidden="true">
              {row.oppWidthPct > 0 && (
                <span className={`mb-tott-fill opp ${oppState}`} style={{ width: `${row.oppWidthPct}%` }} />
              )}
            </div>
          </div>
        </div>;
      })}
    </div>

    {(tape.own.shotMix.hasData || tape.opp.shotMix.hasData) && (
      <div className="mb-tott-mix-grid">
        {([
          { side: tape.own, tone: 'own' as const },
          { side: tape.opp, tone: 'opp' as const },
        ]).map(({ side, tone }) => {
          const m = side.shotMix;
          return <div key={tone} className="mb-tott-mix-item">
            <div className="mb-tott-mix-top">
              <span className="mb-tott-mix-who">
                Where <strong className={tone}>{side.tag}</strong> shoots
              </span>
              {m.hasData ? (
                <span className="mb-tott-mix-stats">
                  <span><i className="paint" /><b className={m.paintPct >= 30 ? 'hi' : ''}>{m.paintPct}%</b> Paint</span>
                  <span className="mb-tott-sep" aria-hidden="true">·</span>
                  <span><i className="mid" /><b className={m.midPct >= 30 ? 'hi' : ''}>{m.midPct}%</b> Mid</span>
                  <span className="mb-tott-sep" aria-hidden="true">·</span>
                  <span><i className="three" /><b className={m.threePct >= 30 ? 'hi' : ''}>{m.threePct}%</b> 3PT</span>
                </span>
              ) : (
                <span className="mb-tott-mix-empty">No mapped shots</span>
              )}
            </div>
            {m.hasData && (
              <div className="mb-diet-bar" aria-hidden="true">
                {m.paintPct > 0 && <span className="paint" style={{ width: `${m.paintPct}%` }} />}
                {m.midPct > 0 && <span className="mid" style={{ width: `${m.midPct}%` }} />}
                {m.threePct > 0 && <span className="three" style={{ width: `${m.threePct}%` }} />}
              </div>
            )}
          </div>;
        })}
      </div>
    )}
  </section>;
}

function TopFiveShotCharts({
  own, opp, windowMode, openPerson,
}: {
  own: MatchupTeam;
  opp: MatchupTeam;
  windowMode: WindowMode;
  openPerson: (personId: string) => void;
}) {
  const [teamSide, setTeamSide] = useState<'opp' | 'own'>('opp');
  const [mode, setMode] = useState<PlayerMapMode>('frequency');

  const oppGroup = useMemo(() => selectTopFiveShooters(opp), [opp]);
  const ownGroup = useMemo(() => selectTopFiveShooters(own), [own]);
  if (oppGroup.players.length === 0 && ownGroup.players.length === 0) return null;

  const activeTeam = teamSide === 'opp' ? opp : own;
  const activeGroup = teamSide === 'opp' ? oppGroup : ownGroup;
  const teamTag = tag(activeTeam);

  return <section className="mb-top5" aria-label="Top five player shot charts">
    <div className="mb-top5-head">
      <div className="mb-top5-title-group">
        <div className="mb-top5-kicker">
          <span className="mb-section-id">TOP 5 SCORERS · SHOT CHARTS</span>
          <span className={`mb-role-pill ${teamSide}`}>
            {teamSide === 'opp' ? `OPP · ${teamTag}` : `YOU · ${teamTag}`}
          </span>
          {!activeGroup.qualified && activeGroup.players.length > 0 && (
            <span className="mb-ff-badge warn">Limited sample</span>
          )}
        </div>
        <div className="mb-top5-caption">
          {mode === 'frequency' ? (
            <>
              <i className="mb-legend-share-warm" aria-hidden="true" />
              <span>Brighter, bigger hexes show each player’s favorite spots · tap any hex for exact numbers</span>
            </>
          ) : mode === 'efficiency' ? (
            <>
              <span>≤0.7</span>
              <i className="mb-legend-efficiency" aria-hidden="true" />
              <span>≥1.4 FG pts/shot · gray &lt; 6 shots · tap any hex</span>
            </>
          ) : (
            <span><b className="mb-dot-made">●</b> Made · <b className="mb-dot-miss">×</b> Missed field goals · tap any shot</span>
          )}
        </div>
      </div>

      <div className="mb-top5-controls">
        <div role="group" className="mb-toggle mb-sub-toggle" aria-label="Select team top five">
          <button type="button" aria-pressed={teamSide === 'opp'} onClick={() => setTeamSide('opp')}>
            OPP · {tag(opp)}
          </button>
          <button type="button" aria-pressed={teamSide === 'own'} onClick={() => setTeamSide('own')}>
            YOU · {tag(own)}
          </button>
        </div>
        <div role="group" className="mb-toggle mb-sub-toggle" aria-label="Shot chart metric">
          <button type="button" aria-pressed={mode === 'frequency'} onClick={() => setMode('frequency')}>Shot share</button>
          <button type="button" aria-pressed={mode === 'efficiency'} onClick={() => setMode('efficiency')}>Efficiency</button>
          <button type="button" aria-pressed={mode === 'dots'} onClick={() => setMode('dots')}>Shots</button>
        </div>
      </div>
    </div>

    {activeGroup.players.length === 0 ? (
      <p className="mb-top5-empty">
        No mapped player shots for {activeTeam.team.name} in {windowMode === 'last5' ? 'the last 5 prior games' : 'this pre-game window'}.
      </p>
    ) : (
      <>
        <div className="mb-top5-grid">
          {activeGroup.players.map((p) => {
            const perGame = (p.profile.points / Math.max(1, p.games)).toFixed(1);
            const paintPct = p.profile.attempts ? Math.round(p.profile.regions.paint.share * 100) : 0;
            const midPct = p.profile.attempts
              ? Math.min(Math.round(p.profile.regions.mid.share * 100), Math.max(0, 100 - paintPct))
              : 0;
            const threePct = p.profile.attempts ? Math.max(0, 100 - paintPct - midPct) : 0;
            return <article key={`${p.id}:${windowMode}`} className="mb-top5-card">
              <div className="mb-top5-player">
                <PlayerPortrait key={p.id + ':' + p.portraitUrl} player={p} size="sm" />
                <div className="mb-top5-player-info">
                  <button
                    type="button"
                    className="mb-top5-name-btn"
                    onClick={() => openPerson(p.id)}
                    title={`Open ${p.name}`}
                  >
                    <strong>{p.name}</strong>
                    <ArrowUpRight size={12} />
                  </button>
                  <div className="mb-top5-statline">
                    {p.bib && <><span>#{p.bib}</span><span className="mb-tott-sep" aria-hidden="true">·</span></>}
                    <span><b>{perGame}</b> FG/G</span>
                    <span className="mb-tott-sep" aria-hidden="true">·</span>
                    <span>{fgPct(p.profile)} FG</span>
                  </div>
                </div>
              </div>

              <CompactPlayerShotChart shots={p.shots} playerName={p.name} mode={mode} />

              <div className="mb-top5-mix">
                <div className="mb-diet-bar mb-top5-bar" aria-hidden="true">
                  {paintPct > 0 && <span className="paint" style={{ width: `${paintPct}%` }} />}
                  {midPct > 0 && <span className="mid" style={{ width: `${midPct}%` }} />}
                  {threePct > 0 && <span className="three" style={{ width: `${threePct}%` }} />}
                </div>
                <div className="mb-top5-mix-labels">
                  <span><i className="paint" /><b className={paintPct >= 35 ? 'hi' : ''}>{paintPct}%</b> Paint</span>
                  <span><i className="mid" /><b className={midPct >= 35 ? 'hi' : ''}>{midPct}%</b> Mid</span>
                  <span><i className="three" /><b className={threePct >= 35 ? 'hi' : ''}>{threePct}%</b> 3PT</span>
                </div>
              </div>
            </article>;
          })}
        </div>
        <p className="mb-top5-foot">
          {activeGroup.qualified
            ? `Top ${activeGroup.players.length} qualified field-goal scorers for ${activeTeam.team.name} (${windowMode === 'last5' ? 'last 5 prior games' : 'pre-tipoff season'}). FG pts/G excludes free throws.`
            : `Observed field-goal shots only — limited sample for ${activeTeam.team.name} in this window. FG pts/G excludes free throws.`}
        </p>
      </>
    )}
  </section>;
}

function PriorMeetings({
  meetings, own, opp, openFixture,
}: {
  meetings: HeadToHeadMeeting[];
  own: MatchupTeam;
  opp: MatchupTeam;
  openFixture: (fixtureId: string) => void;
}) {
  if (!meetings.length) return null;
  return <section className="mb-h2h" aria-label="Earlier meetings this season">
    <div className="mb-h2h-head">
      <span className="mb-section-id"><History size={13} /> EARLIER THIS SEASON ({meetings.length})</span>
      <span className="mb-snapshot-sub">Direct prior meetings before tip-off</span>
    </div>
    <div className="mb-h2h-list">
      {meetings.map((m) => {
        const { date } = formatDateTimeBadge(m.fixture.startTimeUTC || m.fixture.startTimeLocal);
        const hasScore = m.ownScore != null && m.oppScore != null;
        return <button
          key={m.fixture.fixtureId}
          type="button"
          className="mb-h2h-row"
          onClick={() => openFixture(m.fixture.fixtureId)}
        >
          <div className="mb-h2h-main">
            <span className="mb-h2h-when">
              {m.outcome && <b className={`mb-wl-badge ${m.outcome === 'W' ? 'w' : 'l'}`}>{m.outcome}</b>}
              <strong>
                {m.ownIsHome ? 'vs' : '@'} {opp.team.name}
                {hasScore ? ` · ${m.ownScore}–${m.oppScore}` : ''}
              </strong>
            </span>
            <small>
              {date}{m.fixture.venue ? ` · ${m.fixture.venue}` : ''}
              {m.ownOffense && m.oppOffense
                ? ` · ${tag(own)} ${efgPct(m.ownOffense)} eFG (${pct(m.ownOffense.regions.three.share)} 3PA) vs ${tag(opp)} ${efgPct(m.oppOffense)} eFG (${pct(m.oppOffense.regions.three.share)} 3PA)`
                : m.reason ? ` · ${m.reason}` : ''}
            </small>
          </div>
          <span className="mb-h2h-cta">Shot chart <ArrowUpRight size={13} /></span>
        </button>;
      })}
    </div>
  </section>;
}

function Personnel({
  opp, players, openTeam, openPerson, selected, setSelected, windowMode,
}: {
  opp: MatchupTeam;
  players: PlayerThreat[];
  openTeam: () => void;
  openPerson: (personId: string) => void;
  selected: string | null;
  setSelected: (s: string | null) => void;
  windowMode: WindowMode;
}) {
  const [showAll, setShowAll] = useState(false);
  const visiblePlayers = showAll ? players : players.slice(0, 5);
  const p = players.find((x) => x.id === selected) || players[0];
  const zone = p ? leadingRange(p) : null;
  const sideLean = useMemo(() => (p ? computeWingCornerSplit(p.shots) : null), [p]);
  const raw = opp.players.filter((x) => x.profile.attempts > 0).slice(0, 4);

  const playerZones = useMemo(() => {
    if (!p) return [];
    return FIBA_ZONES
      .map((z) => ({ zone: z, stats: p.profile.zones[z.id] }))
      .filter((item) => item.stats.attempts > 0)
      .sort((a, b) => b.stats.attempts - a.stats.attempts || b.stats.points - a.stats.points);
  }, [p]);

  return <>
    <div className="mb-section-head">
      <div>
        <div className="mb-section-id">PERSONNEL · {tag(opp)}</div>
        <h2>Players to know</h2>
      </div>
      <button type="button" className="mb-link" onClick={openTeam}>Team report <ArrowUpRight size={14} /></button>
    </div>

    {p ? <>
      <div className="mb-personnel-sub">
        <p className="mb-caption">
          {players.length} qualified FG scoring {players.length === 1 ? 'threat' : 'threats'}. Select a player to inspect shots.
        </p>
        {players.length > 5 && (
          <button type="button" className="mb-expand-btn" onClick={() => setShowAll((v) => !v)}>
            {showAll ? 'Top 5' : `All ${players.length}`}
          </button>
        )}
      </div>

      <div className="mb-watchlist" role="group" aria-label="Player shot profile">
        {visiblePlayers.map((x) => {
          const perGame = (x.profile.points / Math.max(1, x.games)).toFixed(1);
          return <button
            type="button"
            key={x.id}
            aria-pressed={p.id === x.id}
            onClick={() => setSelected(x.id)}
          >
            <PlayerPortrait key={x.id + ':' + x.portraitUrl} player={x} />
            <span className="mb-watchlist-meta">
              <strong>{x.name}</strong>
              <small>{x.bib ? '#' + x.bib + ' · ' : ''}{perGame} FG/G</small>
            </span>
          </button>;
        })}
      </div>

      <div className="mb-profile" key={`${p.id}:${windowMode}`}>
        <div className="mb-player-map">
          <PlayerShotMap shots={p.shots} playerName={p.name} />
        </div>

        <div className="mb-player-read">
          <div className="mb-player-ident">
            <PlayerPortrait key={p.id + ':' + p.portraitUrl} player={p} size="lg" />
            <div>
              <span className="mb-section-id">{p.id === players[0]?.id ? 'TOP QUALIFIED FG SCORER' : 'SHOT PROFILE'}</span>
              <button type="button" className="mb-player-name-link" onClick={() => openPerson(p.id)}>
                <h3>{p.name}</h3>
                <ArrowUpRight size={14} />
              </button>
              <span className="mb-profile-jersey">
                {p.bib ? `#${p.bib} · ` : ''}{tag(opp)} · {p.games} {p.games === 1 ? 'game' : 'games'} with shots
              </span>
            </div>
          </div>

          <div className="mb-player-quickstats">
            <div>
              <strong>{(p.profile.points / Math.max(1, p.games)).toFixed(1)}</strong>
              <small>FG pts/G</small>
              <em>{p.profile.points} pts</em>
            </div>
            <div>
              <strong>{pct(p.profile.attempts / Math.max(1, opp.offense.attempts))}</strong>
              <small>Team FGA</small>
              <em>{p.profile.attempts}/{opp.offense.attempts}</em>
            </div>
            <div>
              <strong>{pps(p.profile)}</strong>
              <small>FG PPS</small>
              <em>{efgPct(p.profile)} eFG</em>
            </div>
          </div>

          <div className="mb-player-diet" aria-label="Player shot distribution">
            {MATCHUP_REGIONS.map((z) => {
              const r = p.profile.regions[z.id];
              return <div key={z.id} className="mb-player-diet-row">
                <div className="mb-player-diet-top">
                  <span>{z.short}</span>
                  <strong>{pct(r.share)}</strong>
                  <small>{r.attempts ? `${r.made}/${r.attempts} (${fgPct(r)})` : '—'}</small>
                </div>
                <div className="mb-player-diet-track">
                  <i className={z.id} style={{ width: `${Math.round(r.share * 100)}%` }} />
                </div>
              </div>;
            })}
          </div>

          <p className="mb-player-summary">
            {zone ? <><b>{pct(p.profile.regions[zone].share)}</b> of attempts {areaText[zone]}.</> : 'Balanced across shot ranges.'}
            {sideLean && sideLean.lean !== 'balanced' && (
              <> Wing/corner 3s lean <b>{sideLean.lean}</b> ({sideLean.pct}% of {sideLean.sample}).</>
            )}
          </p>
          <small>{p.profile.made}/{p.profile.attempts} FG ({fgPct(p.profile)}) across {p.games} usable games.</small>
        </div>
      </div>

      <details className="mb-disclosure">
        <summary>Player shot zones ({playerZones.length}) <ChevronDown size={15} /></summary>
        <dl className="mb-stat-list">
          {playerZones.map(({ zone: z, stats }) => (
            <div key={z.id}>
              <dt>{z.label}</dt>
              <dd>{pct(stats.share)} · {stats.made}/{stats.attempts} FG ({fgPct(stats)}) · {pps(stats)} PPS</dd>
            </div>
          ))}
        </dl>
        <p className="mb-footnote">
          Field-goal points exclude free throws and are averaged over usable games in which this player attempted a field goal. Not official PPG or a projected lineup.
        </p>
      </details>
    </> : (
      <div className="mb-limited">
        <h3>No qualified player sample yet</h3>
        <p>Not enough data in this window to identify reliable personnel priorities.</p>
        {raw.length > 0 && <>
          <small>Observed FG points only, not a ranking:</small>
          <div className="mb-observed-players">
            {raw.map((x) => (
              <button type="button" key={x.id} className="mb-observed-btn" onClick={() => openPerson(x.id)}>
                <PlayerPortrait key={x.id + ':' + x.portraitUrl} player={x} />
                <span>
                  <b>{x.name}</b>
                  <small>{x.bib ? '#' + x.bib + ' · ' : ''}{x.profile.points} FG pts ({x.profile.made}/{x.profile.attempts} FG · {x.games}G)</small>
                </span>
                <ArrowUpRight size={13} />
              </button>
            ))}
          </div>
        </>}
      </div>
    )}
  </>;
}

export function MatchupBrief({
  own, opp, partial, historical, unknownDateGames, leagueShortName, leagueAnalytics,
  openEvidence, openTeam, openPerson, openFixture,
}: {
  own: MatchupTeam;
  opp: MatchupTeam;
  partial: boolean;
  historical: boolean;
  unknownDateGames: number;
  leagueShortName: string;
  leagueAnalytics?: LeagueTeamAnalyticsSummary | null;
  openEvidence: () => void;
  openTeam: () => void;
  openPerson: (personId: string) => void;
  openFixture: (fixtureId: string) => void;
}) {
  const [windowMode, setWindowMode] = useState<WindowMode>('all');
  const [side, setSide] = useState<Side>('defend');
  const [selected, setSelected] = useState<string | null>(null);
  const [focusState, setFocusState] = useState<{ region: RegionId | null; fibaZone: ZoneId | null; nonce: number }>({
    region: null, fibaZone: null, nonce: 0,
  });
  const [ffFocus, setFfFocus] = useState<{ side: Side; nonce: number }>({ side: 'defend', nonce: 0 });
  const board = useRef<HTMLElement>(null);
  const personnel = useRef<HTMLElement>(null);
  const ffRef = useRef<HTMLDivElement>(null);

  const canSliceLast5 = own.eligible > 5 || opp.eligible > 5;
  const activeOwn = useMemo(
    () => (windowMode === 'last5' ? sliceMatchupTeamWindow(own, 5) : own),
    [own, windowMode]
  );
  const activeOpp = useMemo(
    () => (windowMode === 'last5' ? sliceMatchupTeamWindow(opp, 5) : opp),
    [opp, windowMode]
  );
  const windowPartial = windowMode === 'all'
    ? partial
    : activeOwn.tracked !== activeOwn.eligible || activeOpp.tracked !== activeOpp.eligible;

  const meetings = useMemo(() => extractHeadToHead(own, opp), [own, opp]);
  const allQualifiedPlayers = useMemo(() => qualifiedThreats(activeOpp, 0), [activeOpp]);
  // Only include season-to-date Four Factors in the brief on live full-season views.
  const briefAnalytics = !historical && windowMode === 'all' ? leagueAnalytics : null;
  const { keys: cards } = useMemo(
    () => buildMatchupBrief(activeOwn, activeOpp, briefAnalytics),
    [activeOwn, activeOpp, briefAnalytics]
  );

  function open(key: BriefKey) {
    if (key.action === 'person') {
      setSelected(allQualifiedPlayers[0]?.id || null);
      personnel.current?.focus({ preventScroll: true });
      personnel.current?.scrollIntoView({ block: 'start' });
      return;
    }
    if (key.kind === 'factor') {
      setFfFocus((prev) => ({ side: key.action as Side, nonce: prev.nonce + 1 }));
      ffRef.current?.focus({ preventScroll: true });
      ffRef.current?.scrollIntoView({ block: 'start' });
      return;
    }
    setSide(key.action);
    if (key.area || key.focusFibaZone) {
      setFocusState((prev) => ({
        region: key.area || null,
        fibaZone: key.focusFibaZone || null,
        nonce: prev.nonce + 1,
      }));
    }
    board.current?.focus({ preventScroll: true });
    board.current?.scrollIntoView({ block: 'start' });
  }

  return <>
    <section className="mb-paper" aria-label="Pre-game plan">
      <div className="mb-paper-head">
        <div>
          <span className="mb-paper-label"><ClipboardList size={15} /> PRE-GAME BRIEF</span>
          <h2>The game plan<span>.</span></h2>
        </div>
        <div className="mb-paper-right">
          {canSliceLast5 && (
            <div role="group" aria-label="Prior games window" className="mb-toggle mb-sub-toggle">
              <button type="button" aria-pressed={windowMode === 'all'} onClick={() => setWindowMode('all')}>Full season</button>
              <button type="button" aria-pressed={windowMode === 'last5'} onClick={() => setWindowMode('last5')}>Last 5</button>
            </div>
          )}
          <span className="mb-paper-aside">Prepared for<br /><strong>{own.team.name}</strong></span>
        </div>
      </div>

      <button
        className={'mb-coverage' + (windowPartial ? ' partial' : hasMatchupEvidence(activeOwn) && hasMatchupEvidence(activeOpp) ? ' verified' : '')}
        type="button"
        onClick={openEvidence}
      >
        {!windowPartial && hasMatchupEvidence(activeOwn) && hasMatchupEvidence(activeOpp)
          ? <span className="mb-verified-dot" aria-hidden="true" />
          : <Info size={15} />}
        <span>
          <b>{windowPartial ? 'Partial coverage' : !hasMatchupEvidence(activeOwn) || !hasMatchupEvidence(activeOpp) ? 'Limited sample' : 'Verified'}</b>
          {' · '}{tag(activeOwn)} {activeOwn.tracked}/{activeOwn.eligible} games · {tag(activeOpp)} {activeOpp.tracked}/{activeOpp.eligible} games
          {windowMode === 'all' && unknownDateGames > 0 ? ` · ${unknownDateGames} undated` : ''}
        </span>
        <span className="mb-coverage-end">
          {windowMode === 'last5' ? 'Last 5 prior games' : historical ? 'Season to tip-off' : 'Season to today'} <ChevronRight size={14} />
        </span>
      </button>

      {cards.length === 0 && (
        <div className="mb-insufficient">
          <h3>No supported priorities yet.</h3>
          <p>No player or zone meets the evidence requirements for a film priority in this window. You can still inspect the team snapshot, available shots, and source games.</p>
        </div>
      )}

      <div className="mb-keys" style={{ gridTemplateColumns: `repeat(${Math.max(1, cards.length)}, minmax(0, 1fr))` }}>
        {cards.map((v, i) => {
          const pPaint = v.player ? Math.round(v.player.profile.regions.paint.share * 100) : 0;
          const pMid = v.player ? Math.round(v.player.profile.regions.mid.share * 100) : 0;
          const pThree = v.player ? Math.max(0, 100 - pPaint - pMid) : 0;
          return <button
            key={v.label}
            type="button"
            className={`mb-key tone-${v.tone}`}
            onClick={() => open(v)}
            aria-label={`${v.label}: ${v.title}. ${v.badge}. View supporting detail`}
          >
            <span className="mb-key-index">
              <b className={`tone-${v.tone}`}>0{i + 1}</b>
              <span className="mb-key-cat">{v.label}</span>
              <span className={`mb-key-badge tone-${v.tone}`}>{v.badge}</span>
              <ArrowDownRight size={14} className="mb-key-arrow" />
            </span>

            <span className="mb-key-hero">
              {v.player
                ? <PlayerPortrait key={v.player.id + ':' + v.player.portraitUrl} player={v.player} size="md" />
                : v.factor
                  ? <MiniFactorGauge factor={v.factor} tone={v.tone} />
                  : (v.area || v.tacticalZone)
                    ? <MiniRegionCourt area={v.area} tacticalZone={v.tacticalZone} tone={v.tone} />
                    : null}
              <span className="mb-key-titles">
                <strong>{v.title}</strong>
                <span className="mb-key-sub">{v.subtitle}</span>
              </span>
            </span>

            <span className="mb-key-chips">
              {v.chips.map((c) => (
                <span key={`${c.label}-${c.value}`} className={`mb-key-chip tone-${c.tone || 'neutral'}`}>
                  {c.detail ? (
                    <>{c.label} <b>{c.value}</b> · {c.detail}</>
                  ) : (
                    <><b>{c.value}</b> {c.label}</>
                  )}
                </span>
              ))}
            </span>

            {v.player && v.player.profile.attempts > 0 && (
              <span className="mb-key-diet" aria-hidden="true">
                {pPaint > 0 && <i className="paint" style={{ width: `${pPaint}%` }} />}
                {pMid > 0 && <i className="mid" style={{ width: `${pMid}%` }} />}
                {pThree > 0 && <i className="three" style={{ width: `${pThree}%` }} />}
              </span>
            )}

            <span className="mb-key-body">{v.body}</span>
          </button>;
        })}
      </div>
    </section>

    <TopFiveShotCharts own={activeOwn} opp={activeOpp} windowMode={windowMode} openPerson={openPerson} />

    <TeamSnapshot own={activeOwn} opp={activeOpp} windowMode={windowMode} />

    {leagueAnalytics && !historical && (
      <div ref={ffRef} tabIndex={-1} className="mb-ff-anchor">
        <MatchupFourFactors
          analytics={leagueAnalytics}
          own={own}
          opp={opp}
          leagueShortName={leagueShortName}
          windowIsLast5={windowMode === 'last5'}
          focusSide={ffFocus.side}
          focusNonce={ffFocus.nonce}
        />
      </div>
    )}

    <PriorMeetings meetings={meetings} own={own} opp={opp} openFixture={openFixture} />

    <div className="mb-study-grid">
      <section ref={board} tabIndex={-1} aria-label="Shot geography" className="mb-study-panel">
        <ShotBoard
          own={activeOwn}
          opp={activeOpp}
          side={side}
          setSide={setSide}
          focusRegion={focusState.region}
          focusFibaZone={focusState.fibaZone}
          focusNonce={focusState.nonce}
        />
      </section>
      <section ref={personnel} tabIndex={-1} aria-label="Players to know" className="mb-study-panel">
        <Personnel
          opp={activeOpp}
          players={allQualifiedPlayers}
          selected={selected}
          setSelected={setSelected}
          openTeam={openTeam}
          openPerson={openPerson}
          windowMode={windowMode}
        />
      </section>
    </div>
  </>;
}

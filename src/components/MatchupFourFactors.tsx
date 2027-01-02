import { useEffect, useMemo, useState } from 'react';
import { Gauge } from 'lucide-react';
import { buildMatchupFourFactors, type CourtSide } from '../matchupBriefing';
import type { MatchupTeam } from '../matchupScouting';
import {
  formatSignedDecimal, percentileTierColor, type LeagueTeamAnalyticsSummary,
} from '../teamAnalytics';

const fmtPct = (v: number | null) => (v != null ? `${v.toFixed(1)}%` : '—');
const fmtDec = (v: number | null) => (v != null ? v.toFixed(1) : '—');

export function MatchupFourFactors({
  analytics, own, opp, leagueShortName, windowIsLast5,
  focusSide, focusNonce = 0,
}: {
  analytics: LeagueTeamAnalyticsSummary;
  own: MatchupTeam;
  opp: MatchupTeam;
  leagueShortName: string;
  windowIsLast5: boolean;
  focusSide?: CourtSide;
  focusNonce?: number;
}) {
  const [side, setSide] = useState<CourtSide>('defend');
  useEffect(() => {
    if (focusNonce > 0 && focusSide) setSide(focusSide);
  }, [focusNonce, focusSide]);
  const data = useMemo(
    () => buildMatchupFourFactors(analytics, own, opp, side),
    [analytics, own, opp, side]
  );
  if (!data) return null;

  const { attacking: att, defending: def, showPercentiles } = data;
  const attOrtgColor = showPercentiles
    ? percentileTierColor(att.ortgRank?.percentile, 'higher')
    : 'var(--text-secondary)';
  const defDrtgColor = showPercentiles
    ? percentileTierColor(def.drtgRank?.percentile, 'lower')
    : 'var(--text-secondary)';

  const fmtBallMove = (t: { tag: string; astPct: number | null; astToRatio: number | null }) => {
    if (t.astPct == null && t.astToRatio == null) return null;
    if (t.astPct != null && t.astToRatio != null) {
      return `${t.tag} assists ${Math.round(t.astPct)}% of baskets (${t.astToRatio.toFixed(2)} assists/TO)`;
    }
    if (t.astPct != null) return `${t.tag} assists ${Math.round(t.astPct)}% of baskets`;
    return `${t.tag} ${t.astToRatio!.toFixed(2)} assists/TO`;
  };
  const attBallMove = fmtBallMove(att);
  const defBallMove = fmtBallMove(def);

  return <section className="mb-ff" aria-label="Four Factors and pace matchup">
    <div className="mb-ff-head">
      <div>
        <div className="mb-section-id"><Gauge size={12} /> FOUR FACTORS &amp; TEMPO · {leagueShortName.toUpperCase()}</div>
        <h2>Efficiency &amp; pace matchup</h2>
        <div className="mb-ff-meta">
          <span>
            {data.ownNetRtg.tag} {analytics.teams[own.team.entityId].metrics.games}G · {data.oppNetRtg.tag} {analytics.teams[opp.team.entityId].metrics.games}G box-tracked · {data.teamCount} {leagueShortName} teams
          </span>
          {data.smallSample && <span className="mb-ff-badge warn">Small sample</span>}
          {windowIsLast5 && <span className="mb-ff-badge">Season box context</span>}
        </div>
      </div>

      <div role="group" aria-label="Four Factors perspective" className="mb-toggle mb-sub-toggle">
        <button type="button" aria-pressed={side === 'defend'} onClick={() => setSide('defend')}>
          Defending {data.oppNetRtg.tag}
        </button>
        <button type="button" aria-pressed={side === 'attack'} onClick={() => setSide('attack')}>
          Attacking {data.oppNetRtg.tag}
        </button>
      </div>
    </div>

    {data.takeaway && (
      <div className="mb-tott-glance mb-ff-takeaway">
        <strong>Matchup takeaway:</strong>{' '}
        {data.takeaway.map((seg, idx) =>
          seg.emphasis
            ? <span key={idx} className={`mb-tott-em-${seg.emphasis}`}>{seg.text}</span>
            : <span key={idx}>{seg.text}</span>
        )}
      </div>
    )}

    {/* Compact 3-part overview strip: Scoring vs Stops, Overall Strength, Game Tempo */}
    <div className="mb-ff-strip">
      <div className="mb-ff-strip-item">
        <span className="mb-ff-strip-label">Points / 100 trips</span>
        <div className="mb-ff-strip-main">
          <span>
            <b className="warm">{fmtDec(att.ortg)}</b>
            {showPercentiles && att.ortgRank && (
              <small style={{ color: attOrtgColor }}> #{att.ortgRank.rank} Off</small>
            )}
          </span>
          <span className="mb-ff-vs">vs</span>
          <span>
            <b className="cool">{fmtDec(def.drtg)}</b>
            {showPercentiles && def.drtgRank && (
              <small style={{ color: defDrtgColor }}> #{def.drtgRank.rank} Def</small>
            )}
          </span>
        </div>
        <span className="mb-ff-strip-sub">{leagueShortName} avg {fmtDec(data.leagueAvg.ortg)}</span>
      </div>

      <div className="mb-ff-strip-item">
        <span className="mb-ff-strip-label">Overall strength</span>
        <div className="mb-ff-strip-main">
          {[data.ownNetRtg, data.oppNetRtg].map((item, idx) => {
            const color = item.val != null
              ? item.val > 0 ? '#4ade80' : item.val < 0 ? '#f87171' : 'var(--text)'
              : 'var(--text)';
            return <span key={item.tag + idx}>
              <b style={{ color }}>{formatSignedDecimal(item.val, 1)}</b>
              <small> {item.tag}{showPercentiles && item.rank ? ` #${item.rank.rank}` : ''}</small>
            </span>;
          })}
        </div>
        <span className="mb-ff-strip-sub">Point diff per 100 trips</span>
      </div>

      <div className="mb-ff-strip-item">
        <span className="mb-ff-strip-label">Game tempo</span>
        <div className="mb-ff-strip-main">
          <b className="mb-ff-tempo-val">{data.tempoLabel}</b>
        </div>
        <span className="mb-ff-strip-sub">
          {data.tempoDetail}
          {data.ownPace.val != null && data.oppPace.val != null
            ? ` (${fmtDec(data.ownPace.val)} vs ${fmtDec(data.oppPace.val)})`
            : ''}
        </span>
      </div>
    </div>

    {/* Direction B: Verdict Rows */}
    <div className="mb-ff-cols-head" aria-hidden="true">
      <span className="warm">{att.tag} Offense</span>
      <span>Four Key Battles</span>
      <span className="cool">{def.tag} Defense</span>
    </div>

    <div className="mb-ff-rows">
      {data.factors.map((f) => {
        const offPct = showPercentiles ? f.offenseRank?.percentile ?? null : null;
        const defPct = showPercentiles ? f.defenseRank?.percentile ?? null : null;
        const offColor = percentileTierColor(offPct, f.offensePolarity);
        const defColor = percentileTierColor(defPct, f.defensePolarity);
        const offStrong = f.verdict.kind === 'offense' || f.verdict.kind === 'marquee';
        const defStrong = f.verdict.kind === 'defense' || f.verdict.kind === 'marquee';

        return <div key={f.id} className="mb-ff-row">
          <div className="mb-ff-side off">
            <div className="mb-ff-side-nums">
              <strong className={offStrong ? 'hi' : ''}>{fmtPct(f.offenseVal)}</strong>
              {showPercentiles && f.offenseRank && (
                <small style={{ color: offColor }}>#{f.offenseRank.rank}/{f.offenseRank.total}</small>
              )}
            </div>
            <span className="mb-ff-side-tag">{f.offensePlain}</span>
          </div>

          <div className="mb-ff-center">
            <div className="mb-ff-center-top">
              <strong>{f.plainLabel}</strong>
              <span className={`mb-ff-verdict kind-${f.verdict.kind}`}>{f.verdict.badge}</span>
            </div>
            <span className="mb-ff-desc">{f.verdict.description}</span>
            {f.leagueAvg != null && (
              <small className="mb-ff-avg">{leagueShortName} avg {fmtPct(f.leagueAvg)}</small>
            )}
          </div>

          <div className="mb-ff-side def">
            <div className="mb-ff-side-nums">
              <strong className={defStrong ? 'hi' : ''}>{fmtPct(f.defenseVal)}</strong>
              {showPercentiles && f.defenseRank && (
                <small style={{ color: defColor }}>#{f.defenseRank.rank}/{f.defenseRank.total}</small>
              )}
            </div>
            <span className="mb-ff-side-tag">{f.defensePlain}</span>
          </div>
        </div>;
      })}
    </div>

    {(attBallMove || defBallMove) && (
      <div className="mb-ff-foot">
        {attBallMove && <span><b>Ball movement:</b> {attBallMove}</span>}
        {defBallMove && <span>{!attBallMove && <><b>Ball movement:</b> </>}{defBallMove}</span>}
      </div>
    )}
  </section>;
}

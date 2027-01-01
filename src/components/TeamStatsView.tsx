import { formatMinutesExact, normalizeTeamGlowColor } from '../api';
import type { FixtureDetailData } from '../types';

interface TeamStatsViewProps {
  detail: FixtureDetailData;
  analysisDetail: FixtureDetailData | null;
}

interface StatRowSpec {
  label: string;
  homeVal: number;
  awayVal: number;
  homeDisplay: string;
  awayDisplay: string;
}

export function TeamStatsView({ detail, analysisDetail }: TeamStatsViewProps) {
  const home = detail.fixture.competitors.find((c) => c.isHome) || detail.fixture.competitors[0];
  const away = detail.fixture.competitors.find((c) => !c.isHome) || detail.fixture.competitors[1];
  const statsRoot = detail.statistics?.data?.advanced || detail.statistics?.data?.base;

  if (!home || !away || !statsRoot) {
    return (
      <div className="section-stack">
        <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
          Team statistics are not available for this game yet.
        </div>
      </div>
    );
  }

  const he = statsRoot.home?.entity || {};
  const ae = statsRoot.away?.entity || {};
  const hextra = statsRoot.home?.extra || {};
  const aextra = statsRoot.away?.extra || {};

  if (he.points == null && ae.points == null) {
    return (
      <div className="section-stack">
        <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
          Team statistics will appear once the game begins.
        </div>
      </div>
    );
  }

  const homeColor = normalizeTeamGlowColor(home.colors?.primary, '#ef4444');
  const awayColor = normalizeTeamGlowColor(away.colors?.primary, '#3b82f6');

  const hFgm = (he.pointsTwoMade ?? 0) + (he.pointsThreeMade ?? 0);
  const hFga = (he.pointsTwoAttempted ?? 0) + (he.pointsThreeAttempted ?? 0);
  const aFgm = (ae.pointsTwoMade ?? 0) + (ae.pointsThreeMade ?? 0);
  const aFga = (ae.pointsTwoAttempted ?? 0) + (ae.pointsThreeAttempted ?? 0);

  const hFgPct = hFga ? (hFgm / hFga) * 100 : 0;
  const aFgPct = aFga ? (aFgm / aFga) * 100 : 0;

  const hTotal = analysisDetail?.analysis?.home?.total;
  const aTotal = analysisDetail?.analysis?.away?.total;

  const shootingRows: StatRowSpec[] = [
    {
      label: 'Field Goals',
      homeVal: hFgPct,
      awayVal: aFgPct,
      homeDisplay: `${hFgm}-${hFga} (${hFgPct.toFixed(1)}%)`,
      awayDisplay: `${aFgm}-${aFga} (${aFgPct.toFixed(1)}%)`,
    },
    {
      label: '2-Pointers',
      homeVal: Number(he.pointsTwoPercentage ?? 0),
      awayVal: Number(ae.pointsTwoPercentage ?? 0),
      homeDisplay: `${he.pointsTwoMade ?? 0}-${he.pointsTwoAttempted ?? 0} (${Number(he.pointsTwoPercentage ?? 0).toFixed(1)}%)`,
      awayDisplay: `${ae.pointsTwoMade ?? 0}-${ae.pointsTwoAttempted ?? 0} (${Number(ae.pointsTwoPercentage ?? 0).toFixed(1)}%)`,
    },
    {
      label: '3-Pointers',
      homeVal: Number(he.pointsThreePercentage ?? 0),
      awayVal: Number(ae.pointsThreePercentage ?? 0),
      homeDisplay: `${he.pointsThreeMade ?? 0}-${he.pointsThreeAttempted ?? 0} (${Number(he.pointsThreePercentage ?? 0).toFixed(1)}%)`,
      awayDisplay: `${ae.pointsThreeMade ?? 0}-${ae.pointsThreeAttempted ?? 0} (${Number(ae.pointsThreePercentage ?? 0).toFixed(1)}%)`,
    },
    {
      label: 'Free Throws',
      homeVal: Number(he.freeThrowsPercentage ?? 0),
      awayVal: Number(ae.freeThrowsPercentage ?? 0),
      homeDisplay: `${he.freeThrowsMade ?? 0}-${he.freeThrowsAttempted ?? 0} (${Number(he.freeThrowsPercentage ?? 0).toFixed(1)}%)`,
      awayDisplay: `${ae.freeThrowsMade ?? 0}-${ae.freeThrowsAttempted ?? 0} (${Number(ae.freeThrowsPercentage ?? 0).toFixed(1)}%)`,
    },
  ];

  if (hTotal?.fieldGoalsEffectivePercentage != null && aTotal?.fieldGoalsEffectivePercentage != null) {
    const hEfg = Number(hTotal.fieldGoalsEffectivePercentage);
    const aEfg = Number(aTotal.fieldGoalsEffectivePercentage);
    shootingRows.push({
      label: 'Effective FG%',
      homeVal: hEfg,
      awayVal: aEfg,
      homeDisplay: `${hEfg.toFixed(1)}%`,
      awayDisplay: `${aEfg.toFixed(1)}%`,
    });
  }

  const boxRows: StatRowSpec[] = [
    {
      label: 'Total Rebounds',
      homeVal: Number(he.rebounds ?? 0),
      awayVal: Number(ae.rebounds ?? 0),
      homeDisplay: String(he.rebounds ?? 0),
      awayDisplay: String(ae.rebounds ?? 0),
    },
    {
      label: 'Off / Def Rebounds',
      homeVal: Number(he.reboundsOffensive ?? 0),
      awayVal: Number(ae.reboundsOffensive ?? 0),
      homeDisplay: `${he.reboundsOffensive ?? 0} / ${he.reboundsDefensive ?? 0}`,
      awayDisplay: `${ae.reboundsOffensive ?? 0} / ${ae.reboundsDefensive ?? 0}`,
    },
    {
      label: 'Team Rebounds',
      homeVal: Number(hextra.rebounds ?? 0),
      awayVal: Number(aextra.rebounds ?? 0),
      homeDisplay: String(hextra.rebounds ?? 0),
      awayDisplay: String(aextra.rebounds ?? 0),
    },
    {
      label: 'Assists',
      homeVal: Number(he.assists ?? 0),
      awayVal: Number(ae.assists ?? 0),
      homeDisplay: String(he.assists ?? 0),
      awayDisplay: String(ae.assists ?? 0),
    },
    {
      label: 'Steals',
      homeVal: Number(he.steals ?? 0),
      awayVal: Number(ae.steals ?? 0),
      homeDisplay: String(he.steals ?? 0),
      awayDisplay: String(ae.steals ?? 0),
    },
    {
      label: 'Blocks',
      homeVal: Number(he.blocks ?? 0),
      awayVal: Number(ae.blocks ?? 0),
      homeDisplay: String(he.blocks ?? 0),
      awayDisplay: String(ae.blocks ?? 0),
    },
    {
      label: 'Turnovers',
      homeVal: Number(he.turnovers ?? 0),
      awayVal: Number(ae.turnovers ?? 0),
      homeDisplay: String(he.turnovers ?? 0),
      awayDisplay: String(ae.turnovers ?? 0),
    },
    {
      label: 'Personal Fouls',
      homeVal: Number(he.foulsTotal ?? 0),
      awayVal: Number(ae.foulsTotal ?? 0),
      homeDisplay: String(he.foulsTotal ?? 0),
      awayDisplay: String(ae.foulsTotal ?? 0),
    },
  ];

  const flowRows: StatRowSpec[] = [];
  const pushFlow = (label: string, hk: string, isTime = false) => {
    const hv = he[hk] ?? hTotal?.[hk];
    const av = ae[hk] ?? aTotal?.[hk];
    if (hv == null && av == null) return;
    if (isTime) {
      flowRows.push({
        label,
        homeVal: 1,
        awayVal: 1,
        homeDisplay: formatMinutesExact(String(hv || '')),
        awayDisplay: formatMinutesExact(String(av || '')),
      });
      return;
    }
    const hn = Number(hv ?? 0);
    const an = Number(av ?? 0);
    flowRows.push({
      label,
      homeVal: hn,
      awayVal: an,
      homeDisplay: String(hn),
      awayDisplay: String(an),
    });
  };

  pushFlow('Points in the Paint', 'pointsInThePaint');
  pushFlow('Fast Break Points', 'pointsFastBreak');
  pushFlow('Second Chance Points', 'pointsSecondChance');
  pushFlow('Points off Turnovers', 'pointsFromTurnover');
  pushFlow('Bench Points', 'pointsFromBench');
  pushFlow('Biggest Lead', 'biggestLead');
  pushFlow('Biggest Scoring Run', 'biggestScoringRun');
  pushFlow('Lead Changes', 'leadChanges');
  pushFlow('Time in Lead', 'timeInLead', true);

  const renderGroup = (title: string, rows: StatRowSpec[]) => {
    if (!rows.length) return null;
    return (
      <div className="card">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 14,
          }}
        >
          <span style={{ fontSize: 12, fontWeight: 700, color: homeColor }}>
            {home.code || home.name}
          </span>
          <h3 className="card-title" style={{ margin: 0 }}>
            {title}
          </h3>
          <span style={{ fontSize: 12, fontWeight: 700, color: awayColor }}>
            {away.code || away.name}
          </span>
        </div>

        {rows.map((r) => {
          const sum = Math.max(1, r.homeVal + r.awayVal);
          return (
            <div key={r.label} className="comp-row">
              <div className="comp-labels">
                <span className="comp-val-left">{r.homeDisplay}</span>
                <span className="comp-name">{r.label}</span>
                <span className="comp-val-right">{r.awayDisplay}</span>
              </div>
              <div className="comp-bars">
                <div className="comp-bar-track left">
                  <div
                    className="comp-bar-fill"
                    style={{ width: `${(r.homeVal / sum) * 100}%`, background: homeColor }}
                  />
                </div>
                <div className="comp-bar-track right">
                  <div
                    className="comp-bar-fill"
                    style={{ width: `${(r.awayVal / sum) * 100}%`, background: awayColor }}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="section-stack">
      {renderGroup('Shooting Splits', shootingRows)}
      {renderGroup('Box Score Totals', boxRows)}
      {renderGroup('Game Flow & Hustle', flowRows)}
    </div>
  );
}

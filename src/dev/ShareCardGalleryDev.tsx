import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Download,
  ExternalLink,
  FlaskConical,
  RefreshCw,
} from 'lucide-react';
import {
  fetchFixtureDetail,
  fetchLeagueFixtures,
  formatDateTimeBadge,
  formatShortPlayerName,
  isGameFinished,
  normalizeTeamGlowColor,
} from '../api';
import { CourtShotPlot } from '../components/CourtShotPlot';
import {
  FloorGeneralGlyph,
  PaintGlassGlyph,
  ShotCastGlyph,
  TakeoverGlyph,
} from '../components/GameCardGlyphs';
import { GameShareCardModal } from '../components/GameShareCardModal';
import {
  buildPlayerGameCardData,
  resolvePlayerGameCard,
  selectBoxScoreCardRecommendations,
  selectShotCastArcShots,
  type GameCardRecommendation,
  type PlayerGameCardData,
} from '../gameCardMetrics';
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  renderPlayerGameCard,
  type GameCardVariant,
} from '../gameCardRenderer';
import { LEAGUES } from '../leagues';
import { extractNormalizedShots } from '../seasonShots';
import { DEFAULT_LEAGUE_BASELINE } from '../shotZones';
import type {
  Competitor,
  FixtureDetailData,
  FixtureSummary,
  PlayerBoxRow,
} from '../types';
import {
  buildDevSeasonShots,
  buildDevShareCardFixtures,
  type DevCardFixture,
  type DevPresetId,
} from './devFixtures';
import './devGallery.css';

type GallerySection = 'all' | 'cards' | 'auditor' | 'shots' | 'ui';

function loadImageElement(
  src: string,
  useCrossOrigin: boolean
): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (useCrossOrigin) img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () =>
      img.naturalWidth > 0 ? resolve(img) : reject(new Error('Empty image'));
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = src;
  });
}

async function loadCanvasSafeImage(
  rawUrl: string | null
): Promise<HTMLImageElement | null> {
  if (!rawUrl) return null;
  try {
    return await loadImageElement(rawUrl, true);
  } catch {
    // Fall back to same-origin allowlisted proxy
  }
  try {
    return await loadImageElement(
      `/api/img-proxy?url=${encodeURIComponent(rawUrl)}`,
      false
    );
  } catch {
    return null;
  }
}

function VariantGlyph({
  variant,
  size = 15,
}: {
  variant: GameCardVariant;
  size?: number;
}) {
  if (variant === 'takeover') return <TakeoverGlyph size={size} />;
  if (variant === 'floorGeneral') return <FloorGeneralGlyph size={size} />;
  if (variant === 'paintGlass') return <PaintGlassGlyph size={size} />;
  return <ShotCastGlyph size={size} />;
}

function variantTitle(variant: GameCardVariant): string {
  if (variant === 'takeover') return 'Game Takeover';
  if (variant === 'floorGeneral') return 'Floor General';
  if (variant === 'paintGlass') return 'Paint & Glass';
  return 'Shot Cast';
}

interface ShareCardCanvasTileProps {
  title: string;
  subtitle: string;
  variant: GameCardVariant;
  cardData: PlayerGameCardData;
  earned?: boolean;
  reason?: string;
  onInspectModal?: () => void;
}

function ShareCardCanvasTile({
  title,
  subtitle,
  variant,
  cardData,
  earned = true,
  reason = '',
  onInspectModal,
}: ShareCardCanvasTileProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [fontsLoaded, setFontsLoaded] = useState(false);
  const [portraitImg, setPortraitImg] = useState<HTMLImageElement | null>(null);
  const [homeLogoImg, setHomeLogoImg] = useState<HTMLImageElement | null>(null);
  const [awayLogoImg, setAwayLogoImg] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    let active = true;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (active) setFontsLoaded(true);
      });
    } else {
      setFontsLoaded(true);
    }
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setPortraitImg(null);
    setHomeLogoImg(null);
    setAwayLogoImg(null);

    if (cardData.personImage) {
      loadCanvasSafeImage(cardData.personImage).then((img) => {
        if (!cancelled) setPortraitImg(img);
      });
    }
    if (cardData.homeLogo) {
      loadCanvasSafeImage(cardData.homeLogo).then((img) => {
        if (!cancelled) setHomeLogoImg(img);
      });
    }
    if (cardData.awayLogo) {
      loadCanvasSafeImage(cardData.awayLogo).then((img) => {
        if (!cancelled) setAwayLogoImg(img);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [cardData.personImage, cardData.homeLogo, cardData.awayLogo]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderPlayerGameCard(canvas, cardData, {
      variant,
      portraitImage: portraitImg,
      homeLogoImage: homeLogoImg,
      awayLogoImage: awayLogoImg,
    });
  }, [
    cardData,
    variant,
    portraitImg,
    homeLogoImg,
    awayLogoImg,
    fontsLoaded,
  ]);

  const autoArcLabel = useMemo(() => {
    if (variant !== 'arcs' || cardData.shots.length === 0) return null;
    const sel = selectShotCastArcShots(cardData.shots);
    if (sel.strategy === 'threes') return `Auto: 3PT arcs (${sel.arcThreeCount})`;
    if (sel.strategy === 'jumpers') {
      return `Auto: 3PT+Mid arcs (${sel.arcShots.length}) · Rim rings (${sel.ringTwoCount})`;
    }
    return `Auto: All FG arcs (${sel.arcShots.length})`;
  }, [variant, cardData.shots]);

  const handleDownload = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dev-${variant}-${cardData.lastName.toLowerCase()}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1200);
    }, 'image/png');
  };

  return (
    <div className={`dev-viz-card-tile ${variant}`}>
      <div className="dev-viz-card-head">
        <div className="dev-viz-card-id">
          <span className={`share-card-header-badge ${variant}`}>
            <VariantGlyph variant={variant} size={15} />
          </span>
          <div style={{ minWidth: 0 }}>
            <div className="dev-viz-card-name">{title}</div>
            <div className="dev-viz-card-meta">{subtitle}</div>
          </div>
        </div>
        <span className={`dev-viz-badge-chip ${variant}`}>
          {earned ? 'Badge' : 'Fallback'}
          {reason ? ` · ${reason}` : ''}
        </span>
      </div>

      <canvas
        ref={canvasRef}
        width={CARD_WIDTH}
        height={CARD_HEIGHT}
        className="dev-viz-canvas"
      />

      <div className="dev-viz-card-foot">
        <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
          {autoArcLabel
            ? autoArcLabel
            : `1080×1350 · ${cardData.points} PTS · ${cardData.rebounds} REB · ${cardData.assists} AST`}
        </span>
        <div style={{ display: 'flex', gap: 6 }}>
          {onInspectModal && (
            <button
              type="button"
              className="dev-viz-mini-btn"
              onClick={() => onInspectModal()}
            >
              <ExternalLink size={12} />
              <span>Modal</span>
            </button>
          )}
          <button
            type="button"
            className="dev-viz-mini-btn"
            onClick={handleDownload}
          >
            <Download size={12} />
            <span>PNG</span>
          </button>
        </div>
      </div>
    </div>
  );
}

interface ModalTarget {
  player: PlayerBoxRow;
  team: Competitor;
  fixtureDetail: FixtureDetailData | null;
  pbpDetail: FixtureDetailData | null;
  variant: GameCardVariant;
  reason: string | null;
  leagueName: string;
  leagueShortName: string;
}

export default function ShareCardGalleryDev() {
  const [section, setSection] = useState<GallerySection>('all');
  const [preset, setPreset] = useState<DevPresetId>('signature');
  const [modalTarget, setModalTarget] = useState<ModalTarget | null>(null);

  // Real Game Auditor state
  const [auditLeagueKey, setAuditLeagueKey] = useState<string>('bsl');
  const [auditGames, setAuditGames] = useState<FixtureSummary[]>([]);
  const [auditGamesLoading, setAuditGamesLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [selectedFixtureId, setSelectedFixtureId] = useState<string>('');
  const [auditDetail, setAuditDetail] = useState<FixtureDetailData | null>(null);
  const [auditPbp, setAuditPbp] = useState<FixtureDetailData | null>(null);
  const [auditDetailLoading, setAuditDetailLoading] = useState(false);
  const [shotSource, setShotSource] = useState<'sample' | 'liveGame'>('sample');

  const sampleFixtures = useMemo(
    () => buildDevShareCardFixtures(preset),
    [preset]
  );
  const devSeasonShots = useMemo(() => buildDevSeasonShots(), []);

  const auditLeague = useMemo(
    () => LEAGUES.find((l) => l.key === auditLeagueKey) || LEAGUES[0],
    [auditLeagueKey]
  );

  const loadSelectedFixture = useCallback(
    async (websiteId: string, fixtureId: string) => {
      if (!fixtureId) return;
      setAuditDetailLoading(true);
      setAuditError(null);
      try {
        const [baseDetail, pbpDetail] = await Promise.all([
          fetchFixtureDetail(websiteId, fixtureId, 'statistics'),
          fetchFixtureDetail(websiteId, fixtureId, 'pbp').catch(() => null),
        ]);
        setAuditDetail(baseDetail);
        setAuditPbp(pbpDetail);
      } catch (err) {
        setAuditError(
          err instanceof Error ? err.message : 'Failed to load fixture details'
        );
      } finally {
        setAuditDetailLoading(false);
      }
    },
    []
  );

  const handleLoadRecentGames = useCallback(
    async (targetKey?: string) => {
      const league =
        LEAGUES.find((l) => l.key === (targetKey || auditLeagueKey)) ||
        LEAGUES[0];
      setAuditGamesLoading(true);
      setAuditError(null);
      try {
        const res = await fetchLeagueFixtures(league.websiteId, league.seasonId);
        const finished = (res.results.length > 0 ? res.results : res.allGames)
          .filter((f) => isGameFinished(f.status?.value))
          .sort(
            (a, b) =>
              new Date(b.startTimeLocal || b.startTimeUTC || 0).getTime() -
              new Date(a.startTimeLocal || a.startTimeUTC || 0).getTime()
          )
          .slice(0, 24);
        setAuditGames(finished);
        if (finished[0]) {
          setSelectedFixtureId(finished[0].fixtureId);
          await loadSelectedFixture(league.websiteId, finished[0].fixtureId);
        } else {
          setSelectedFixtureId('');
          setAuditDetail(null);
          setAuditPbp(null);
        }
      } catch (err) {
        setAuditError(
          err instanceof Error ? err.message : 'Failed to fetch recent games'
        );
      } finally {
        setAuditGamesLoading(false);
      }
    },
    [auditLeagueKey, loadSelectedFixture]
  );

  const auditTeamData = useMemo(() => {
    if (!auditDetail) return [];
    const competitors = auditDetail.fixture.competitors || [];
    const home = competitors.find((c) => c.isHome) || competitors[0];
    const away = competitors.find((c) => !c.isHome) || competitors[1];
    const statsRoot =
      auditDetail.statistics?.data?.advanced ||
      auditDetail.statistics?.data?.base;
    if (!home || !away || !statsRoot) return [];

    const teams = [
      {
        team: home,
        opp: away,
        rows: statsRoot.home?.persons?.[0]?.rows || [],
      },
      {
        team: away,
        opp: home,
        rows: statsRoot.away?.persons?.[0]?.rows || [],
      },
    ];

    return teams.map(({ team, opp, rows }) => {
      const awards = selectBoxScoreCardRecommendations({
        rows,
        team,
        opp,
        pbpDetail: auditPbp,
        maxPerTeam: 3,
      });
      const activeRows = rows
        .filter((r) => r.participated !== false)
        .sort(
          (a, b) =>
            (awards.has(b.personId) ? 1 : 0) -
              (awards.has(a.personId) ? 1 : 0) ||
            (b.statistics?.points ?? 0) - (a.statistics?.points ?? 0)
        );
      const awardedCards = activeRows
        .filter((r) => awards.has(r.personId))
        .map((player) => {
          const rec = awards.get(player.personId)!;
          const cardData = buildPlayerGameCardData({
            player,
            team,
            fixtureDetail: auditDetail,
            pbpDetail: auditPbp,
            leagueName: auditLeague.name,
            leagueShortName: auditLeague.shortName,
            leagueBaseline: DEFAULT_LEAGUE_BASELINE,
          });
          return { player, team, rec, cardData };
        });
      return { team, opp, rows: activeRows, awards, awardedCards };
    });
  }, [auditDetail, auditPbp, auditLeague]);

  const allAuditAwardedCards = useMemo(
    () => auditTeamData.flatMap((t) => t.awardedCards),
    [auditTeamData]
  );

  const liveGameShots = useMemo(
    () => extractNormalizedShots(auditPbp),
    [auditPbp]
  );

  const activeShots =
    shotSource === 'liveGame' && liveGameShots.length > 0
      ? liveGameShots
      : devSeasonShots;

  const openSampleModal = (fx: DevCardFixture) => {
    setModalTarget({
      player: fx.player,
      team: fx.team,
      fixtureDetail: fx.fixtureDetail,
      pbpDetail: fx.pbpDetail,
      variant: fx.variant,
      reason: fx.recommendation.reason,
      leagueName: fx.leagueName,
      leagueShortName: fx.leagueShortName,
    });
  };

  const openLivePlayerModal = (
    player: PlayerBoxRow,
    team: Competitor,
    opp: Competitor,
    rows: PlayerBoxRow[],
    explicitRec?: GameCardRecommendation
  ) => {
    const rec =
      explicitRec ||
      resolvePlayerGameCard({
        player,
        team,
        opp,
        teamRows: rows,
        pbpDetail: auditPbp,
      });
    if (!rec) return;
    setModalTarget({
      player,
      team,
      fixtureDetail: auditDetail,
      pbpDetail: auditPbp,
      variant: rec.variant,
      reason: rec.reason,
      leagueName: auditLeague.name,
      leagueShortName: auditLeague.shortName,
    });
  };

  const showSection = (id: Exclude<GallerySection, 'all'>) =>
    section === 'all' || section === id;

  return (
    <div className="dev-viz-page">
      <header className="dev-viz-topbar">
        <div className="dev-viz-topbar-inner">
          <div className="dev-viz-title-wrap">
            <span className="dev-viz-pill">
              <FlaskConical
                size={11}
                style={{ verticalAlign: '-1px', marginRight: 4 }}
              />
              DEV ONLY
            </span>
            <h1 className="dev-viz-title">Visualization Test Gallery</h1>
          </div>

          <nav className="dev-viz-nav" aria-label="Gallery sections">
            {(
              [
                ['all', 'All Views'],
                ['cards', 'Share Cards (4)'],
                ['auditor', 'Real Game Auditor'],
                ['shots', 'Shot Charts (6)'],
                ['ui', 'Badges & UI'],
              ] as Array<[GallerySection, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`dev-viz-nav-btn ${section === id ? 'active' : ''}`}
                onClick={() => setSection(id)}
              >
                {label}
              </button>
            ))}

            <a href="/" className="dev-viz-back-link">
              <ArrowLeft size={13} />
              <span>Back to App</span>
            </a>
          </nav>
        </div>
      </header>

      <main className="dev-viz-main">
        {/* SECTION 1: ALL 4 SHARE CARDS SIDE-BY-SIDE */}
        {showSection('cards') && (
          <section className="dev-viz-section">
            <div className="dev-viz-section-head">
              <div>
                <h2 className="dev-viz-section-title">
                  Single-Game 4:5 Share Cards
                </h2>
                <div className="dev-viz-section-sub">
                  Side-by-side live 1080×1350 canvas renders for all 4 locked archetypes.
                </div>
              </div>

              <div className="dev-viz-controls">
                <div className="dev-viz-chip-group" role="group" aria-label="Sample preset">
                  {(
                    [
                      ['signature', 'Signature Showcase'],
                      ['edgeCases', 'Edge Cases & OT'],
                      ['emptyPbp', 'No PBP Fallback'],
                    ] as Array<[DevPresetId, string]>
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={`dev-viz-chip ${preset === id ? 'active' : ''}`}
                      onClick={() => setPreset(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="dev-viz-cards-grid">
              {sampleFixtures.map((fx) => (
                <ShareCardCanvasTile
                  key={fx.id}
                  title={fx.label}
                  subtitle={`${fx.player.personName} · ${fx.team.name}`}
                  variant={fx.variant}
                  cardData={fx.cardData}
                  earned={fx.recommendation.earned}
                  reason={fx.recommendation.reason}
                  onInspectModal={() => openSampleModal(fx)}
                />
              ))}
            </div>
          </section>
        )}

        {/* SECTION 2: REAL GAME BADGE & CARD AUDITOR */}
        {showSection('auditor') && (
          <section className="dev-viz-section">
            <div className="dev-viz-section-head">
              <div>
                <h2 className="dev-viz-section-title">
                  Real Game Badge &amp; Card Auditor
                </h2>
                <div className="dev-viz-section-sub">
                  Load real completed games to audit opinionated Box Score badges and inspect live portraits &amp; team logos.
                </div>
              </div>

              <div className="dev-viz-controls">
                <select
                  className="dev-viz-select"
                  aria-label="Select league"
                  value={auditLeagueKey}
                  onChange={(e) => {
                    const nextKey = e.target.value;
                    setAuditLeagueKey(nextKey);
                    if (auditGames.length > 0) {
                      handleLoadRecentGames(nextKey);
                    }
                  }}
                >
                  {LEAGUES.filter((l) => l.group === 'Pro & Cup').map((l) => (
                    <option key={l.key} value={l.key}>
                      {l.shortName} — {l.name}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  className="primary-btn"
                  style={{
                    padding: '7px 13px',
                    fontSize: 12,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                  disabled={auditGamesLoading}
                  onClick={() => handleLoadRecentGames()}
                >
                  <RefreshCw size={13} />
                  <span>
                    {auditGamesLoading
                      ? 'Loading…'
                      : auditGames.length > 0
                      ? 'Reload Games'
                      : 'Load Real Games'}
                  </span>
                </button>

                {auditGames.length > 0 && (
                  <select
                    className="dev-viz-select"
                    aria-label="Select completed fixture"
                    value={selectedFixtureId}
                    onChange={(e) => {
                      const fid = e.target.value;
                      setSelectedFixtureId(fid);
                      loadSelectedFixture(auditLeague.websiteId, fid);
                    }}
                  >
                    {auditGames.map((g) => {
                      const h = g.competitors.find((c) => c.isHome) || g.competitors[0];
                      const a = g.competitors.find((c) => !c.isHome) || g.competitors[1];
                      const { date } = formatDateTimeBadge(
                        g.startTimeLocal || g.startTimeUTC
                      );
                      return (
                        <option key={g.fixtureId} value={g.fixtureId}>
                          {date} · {h?.code || h?.name} {h?.score ?? 0}–{a?.score ?? 0}{' '}
                          {a?.code || a?.name}
                        </option>
                      );
                    })}
                  </select>
                )}
              </div>
            </div>

            {auditError && (
              <div
                className="card"
                style={{ borderColor: 'rgba(248, 113, 113, 0.45)', color: '#fca5a5', fontSize: 12.5 }}
              >
                {auditError}
              </div>
            )}

            {auditDetailLoading && (
              <div className="skeleton" style={{ height: 140, borderRadius: 16 }} />
            )}

            {!auditDetailLoading && auditTeamData.length > 0 && (
              <>
                <div className="dev-viz-auditor-grid">
                  {auditTeamData.map(({ team, opp, rows, awards }) => (
                    <div key={team.entityId} className="dev-viz-roster-card">
                      <div className="dev-viz-roster-title">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                          {team.logo && (
                            <img
                              src={team.logo}
                              alt=""
                              style={{ width: 20, height: 20, objectFit: 'contain' }}
                            />
                          )}
                          <span>
                            {team.name} ({team.score ?? 0})
                          </span>
                        </span>
                        <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                          {awards.size} badge{awards.size === 1 ? '' : 's'} awarded
                        </span>
                      </div>

                      <table className="dev-viz-roster-table">
                        <thead>
                          <tr>
                            <th>Player</th>
                            <th>PTS</th>
                            <th>REB</th>
                            <th>AST</th>
                            <th>BLK</th>
                            <th>3PT</th>
                            <th>+/-</th>
                            <th>Card</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((r) => {
                            const s = r.statistics || {};
                            const award = awards.get(r.personId);
                            const resolved = resolvePlayerGameCard({
                              player: r,
                              team,
                              opp,
                              teamRows: rows,
                              pbpDetail: auditPbp,
                            });
                            return (
                              <tr
                                key={r.personId}
                                className={`clickable ${award ? 'awarded' : ''}`}
                                onClick={() =>
                                  openLivePlayerModal(
                                    r,
                                    team,
                                    opp,
                                    rows,
                                    award || resolved || undefined
                                  )
                                }
                              >
                                <td style={{ fontWeight: award ? 700 : 500 }}>
                                  {formatShortPlayerName(r.personName)}
                                </td>
                                <td style={{ fontWeight: 700 }}>{s.points ?? 0}</td>
                                <td>{s.rebounds ?? 0}</td>
                                <td>{s.assists ?? 0}</td>
                                <td>{s.blocks ?? 0}</td>
                                <td>
                                  {s.pointsThreeMade ?? 0}-{s.pointsThreeAttempted ?? 0}
                                </td>
                                <td>
                                  {s.plusMinus != null
                                    ? s.plusMinus > 0
                                      ? `+${s.plusMinus}`
                                      : s.plusMinus
                                    : '—'}
                                </td>
                                <td>
                                  {award ? (
                                    <span className={`dev-viz-badge-chip ${award.variant}`}>
                                      <VariantGlyph variant={award.variant} size={10} />
                                      <span>{award.badgeLabel}</span>
                                    </span>
                                  ) : resolved ? (
                                    <span
                                      style={{
                                        fontSize: 10,
                                        color: 'var(--text-secondary)',
                                      }}
                                    >
                                      ({resolved.badgeLabel})
                                    </span>
                                  ) : (
                                    '—'
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ))}
                </div>

                {allAuditAwardedCards.length > 0 ? (
                  <div className="dev-viz-cards-grid">
                    {allAuditAwardedCards.map(({ player, team, rec, cardData }) => {
                      const entry = auditTeamData.find(
                        (t) => t.team.entityId === team.entityId
                      );
                      return (
                        <ShareCardCanvasTile
                          key={`${selectedFixtureId}-${player.personId}`}
                          title={variantTitle(rec.variant)}
                          subtitle={`${player.personName} · ${team.name}`}
                          variant={rec.variant}
                          cardData={cardData}
                          earned={true}
                          reason={rec.reason}
                          onInspectModal={() =>
                            entry &&
                            openLivePlayerModal(
                              player,
                              team,
                              entry.opp,
                              entry.rows,
                              rec
                            )
                          }
                        />
                      );
                    })}
                  </div>
                ) : (
                  <div
                    className="card"
                    style={{ textAlign: 'center', color: 'var(--text-secondary)', fontSize: 12.5 }}
                  >
                    No standout Box Score badges awarded in this fixture — click any player row above to preview their fallback card.
                  </div>
                )}
              </>
            )}

            {!auditDetailLoading && auditTeamData.length === 0 && !auditError && (
              <div
                className="card"
                style={{
                  textAlign: 'center',
                  color: 'var(--text-secondary)',
                  fontSize: 12.5,
                  padding: '20px 16px',
                }}
              >
                Click <strong>Load Real Games</strong> above to pull recent completed fixtures and inspect live badges, player portraits, and club crests side-by-side.
              </div>
            )}
          </section>
        )}

        {/* SECTION 3: SHOT CHART VISUALIZATIONS (6 MODES SIDE-BY-SIDE) */}
        {showSection('shots') && (
          <section className="dev-viz-section">
            <div className="dev-viz-section-head">
              <div>
                <h2 className="dev-viz-section-title">
                  Shot Chart Visualizations (All 6 Views)
                </h2>
                <div className="dev-viz-section-sub">
                  Hex+Contour (vs Avg / PPS / Scoring), Heat Map, Zones, and Dots rendered together ({activeShots.length} shots).
                </div>
              </div>

              {liveGameShots.length > 0 && (
                <div className="dev-viz-chip-group">
                  <button
                    type="button"
                    className={`dev-viz-chip ${shotSource === 'sample' ? 'active' : ''}`}
                    onClick={() => setShotSource('sample')}
                  >
                    144-Shot Sample
                  </button>
                  <button
                    type="button"
                    className={`dev-viz-chip ${shotSource === 'liveGame' ? 'active' : ''}`}
                    onClick={() => setShotSource('liveGame')}
                  >
                    Loaded Live Game ({liveGameShots.length})
                  </button>
                </div>
              )}
            </div>

            <div className="dev-viz-shots-grid">
              {(
                [
                  { id: 'hex-vsAvg', title: 'Hex + Contour · vs Avg', mode: 'hex', metric: 'vsAvg' },
                  { id: 'hex-pps', title: 'Hex + Contour · PPS', mode: 'hex', metric: 'pps' },
                  { id: 'hex-vol', title: 'Hex + Contour · Scoring', mode: 'hex', metric: 'volume' },
                  { id: 'heat', title: 'Heat Map', mode: 'heat', metric: 'vsAvg' },
                  { id: 'zones', title: 'Zones · vs Avg', mode: 'zones', metric: 'vsAvg' },
                  { id: 'dots', title: 'Dots (Make / Miss)', mode: 'dots', metric: 'vsAvg' },
                ] as const
              ).map((cfg) => (
                <div key={cfg.id} className="dev-viz-shot-card">
                  <div className="dev-viz-shot-label">
                    <span>{cfg.title}</span>
                    <span style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                      {cfg.mode} · {cfg.metric}
                    </span>
                  </div>
                  <CourtShotPlot
                    key={`${cfg.id}-${shotSource}-${activeShots.length}`}
                    shots={activeShots}
                    homeColor={normalizeTeamGlowColor('#e13b2d', '#ef4444')}
                    awayColor="#3b82f6"
                    showTeamLegend={false}
                    compact={true}
                    defaultMode={cfg.mode}
                    defaultMetric={cfg.metric}
                    leagueBaseline={DEFAULT_LEAGUE_BASELINE}
                    leagueLabel="BSL"
                    hideControls={true}
                    hideSummaryTiles={true}
                    showInsights={false}
                  />
                </div>
              ))}
            </div>
          </section>
        )}

        {/* SECTION 4: BADGE GLYPHS & UI PRIMITIVES */}
        {showSection('ui') && (
          <section className="dev-viz-section">
            <div className="dev-viz-section-head">
              <div>
                <h2 className="dev-viz-section-title">
                  Custom SVG Glyphs &amp; UI Primitives
                </h2>
                <div className="dev-viz-section-sub">
                  Box Score quick-share pills, Player Sheet featured buttons, and Modal header badges.
                </div>
              </div>
            </div>

            <div className="dev-viz-ui-grid">
              <div className="dev-viz-ui-box">
                <div className="dev-viz-ui-heading">Box Score Pills (24×22px)</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center' }}>
                  {(
                    [
                      ['takeover', 'Takeover'],
                      ['arcs', 'Shot Cast'],
                      ['floorGeneral', 'Floor Gen'],
                      ['paintGlass', 'Paint & Glass'],
                    ] as Array<[GameCardVariant, string]>
                  ).map(([variant, label]) => (
                    <div
                      key={variant}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}
                    >
                      <span className={`box-share-pill ${variant}`}>
                        <VariantGlyph variant={variant} size={13} />
                      </span>
                      <span style={{ fontSize: 12.5, fontWeight: 700 }}>{label}</span>
                    </div>
                  ))}
                </div>

                <div className="dev-viz-ui-heading" style={{ marginTop: 10 }}>
                  Modal Header Badges (32×32px)
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center' }}>
                  {(
                    ['takeover', 'arcs', 'floorGeneral', 'paintGlass'] as GameCardVariant[]
                  ).map((variant) => (
                    <span key={variant} className={`share-card-header-badge ${variant}`}>
                      <VariantGlyph variant={variant} size={16} />
                    </span>
                  ))}
                </div>
              </div>

              <div className="dev-viz-ui-box">
                <div className="dev-viz-ui-heading">Player Sheet Featured Buttons</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {sampleFixtures.map((fx) => (
                    <button
                      key={fx.id}
                      type="button"
                      className={`player-sheet-share-btn player-sheet-share-featured ${fx.variant} recommended`}
                      onClick={() => openSampleModal(fx)}
                    >
                      <span className={`player-sheet-share-icon ${fx.variant}`}>
                        <VariantGlyph variant={fx.variant} size={17} />
                      </span>
                      <span className="player-sheet-share-copy">
                        <span className="player-sheet-share-title">
                          {fx.label}
                          <span className={`player-sheet-share-tag ${fx.variant}`}>
                            Badge
                          </span>
                        </span>
                        <span className="player-sheet-share-sub">
                          {fx.recommendation.reason} · {fx.player.personName}
                        </span>
                      </span>
                      <span className="player-sheet-share-cta" aria-hidden="true">
                        <ArrowRight size={15} />
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
        )}
      </main>

      <GameShareCardModal
        player={modalTarget?.player || null}
        team={modalTarget?.team || null}
        fixtureDetail={modalTarget?.fixtureDetail || null}
        pbpDetail={modalTarget?.pbpDetail || null}
        pbpLoading={false}
        onEnsurePbp={() => {}}
        variant={modalTarget?.variant}
        suggestionReason={modalTarget?.reason}
        leagueName={modalTarget?.leagueName}
        leagueShortName={modalTarget?.leagueShortName}
        leagueBaseline={DEFAULT_LEAGUE_BASELINE}
        onClose={() => setModalTarget(null)}
      />
    </div>
  );
}

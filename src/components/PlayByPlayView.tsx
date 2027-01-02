import { useEffect, useMemo, useState } from 'react';
import { Crosshair } from 'lucide-react';
import {
  formatClock,
  formatPeriodShort,
  normalizeTeamGlowColor,
} from '../api';
import { localizeZoneLabel, useI18n } from '../i18n';
import { extractNormalizedShots } from '../seasonShots';
import { classifyShotZone, FIBA_ZONES, type NormalizedShot } from '../shotZones';
import type {
  Competitor,
  FixtureDetailData,
  PlayByPlayEvent,
  PlayerBoxRow,
} from '../types';
import { CourtShotPlot } from './CourtShotPlot';

interface PlayByPlayViewProps {
  detail?: FixtureDetailData | null;
  pbpDetail: FixtureDetailData | null;
  loading: boolean;
  onSelectPlayer?: (player: PlayerBoxRow, team: Competitor) => void;
}

const ZONE_LABEL_BY_ID = new Map(FIBA_ZONES.map((z) => [z.id, z.label]));

export function PlayByPlayView({
  detail = null,
  pbpDetail,
  loading,
  onSelectPlayer,
}: PlayByPlayViewProps) {
  const [selectedPeriod, setSelectedPeriod] = useState<number | 'all'>('all');
  const [teamFilter, setTeamFilter] = useState<'all' | 'home' | 'away'>('all');
  const [playerFilter, setPlayerFilter] = useState<string>('all');
  const [scoringOnly, setScoringOnly] = useState(false);
  const [newestFirst, setNewestFirst] = useState(true);
  const [expandedEventKey, setExpandedEventKey] = useState<string | null>(null);
  const { lang, msg } = useI18n();

  const fixture = pbpDetail?.fixture || detail?.fixture;
  const fixtureId = fixture?.fixtureId || '';
  const home = fixture?.competitors.find((c) => c.isHome) || fixture?.competitors[0];
  const away = fixture?.competitors.find((c) => !c.isHome) || fixture?.competitors[1];

  useEffect(() => {
    setSelectedPeriod('all');
    setTeamFilter('all');
    setPlayerFilter('all');
    setExpandedEventKey(null);
  }, [fixtureId]);

  const homeColor = normalizeTeamGlowColor(home?.colors?.primary, '#ef4444');
  const awayColor = normalizeTeamGlowColor(away?.colors?.primary, '#3b82f6');

  const periods = pbpDetail?.periodData || [];

  // Map personId -> { player, team } from box score detail so player taps open PlayerSheet
  const playerSheetLookup = useMemo(() => {
    const map = new Map<string, { player: PlayerBoxRow; team: Competitor }>();
    const statsRoot =
      detail?.statistics?.data?.advanced || detail?.statistics?.data?.base;
    if (home) {
      for (const row of statsRoot?.home?.persons?.[0]?.rows || []) {
        if (row.personId) map.set(row.personId, { player: row, team: home });
      }
    }
    if (away) {
      for (const row of statsRoot?.away?.persons?.[0]?.rows || []) {
        if (row.personId) map.set(row.personId, { player: row, team: away });
      }
    }
    return map;
  }, [detail, home, away]);

  // Map eventId -> NormalizedShot for 2PT/3PT plays with valid court coordinates
  const shotByEventId = useMemo(() => {
    const map = new Map<string, NormalizedShot>();
    for (const s of extractNormalizedShots(pbpDetail)) {
      if (s.eventId) map.set(s.eventId, s);
    }
    return map;
  }, [pbpDetail]);

  // Unique players appearing in PBP events, scoped by selected team
  const playersInPbp = useMemo(() => {
    const map = new Map<
      string,
      { id: string; name: string; bib?: string | null; teamCode?: string }
    >();
    for (const p of periods) {
      for (const ev of p.events || []) {
        if (!ev.personId || !ev.name) continue;
        if (teamFilter === 'home' && home && ev.entityId !== home.entityId) continue;
        if (teamFilter === 'away' && away && ev.entityId !== away.entityId) continue;
        if (!map.has(ev.personId)) {
          const teamCode =
            home && ev.entityId === home.entityId
              ? home.code || home.name
              : away && ev.entityId === away.entityId
              ? away.code || away.name
              : undefined;
          map.set(ev.personId, {
            id: ev.personId,
            name: ev.name,
            bib: ev.bib,
            teamCode,
          });
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [periods, teamFilter, home, away]);

  const events = useMemo(() => {
    const list: Array<{ ev: PlayByPlayEvent; rowKey: string }> = [];
    for (const p of periods) {
      if (selectedPeriod !== 'all' && p.periodId !== selectedPeriod) continue;
      const periodEvents = p.events || [];
      for (let i = 0; i < periodEvents.length; i++) {
        const ev = periodEvents[i];
        if (teamFilter === 'home' && home && ev.entityId !== home.entityId) {
          continue;
        }
        if (teamFilter === 'away' && away && ev.entityId !== away.entityId) {
          continue;
        }
        if (playerFilter !== 'all' && ev.personId !== playerFilter) {
          continue;
        }
        if (scoringOnly) {
          const isScoringShot =
            (ev.eventType === '2pt' ||
              ev.eventType === '3pt' ||
              ev.eventType === 'freeThrow') &&
            ev.success === true;
          if (!isScoringShot) continue;
        }
        list.push({ ev, rowKey: ev.eventId || `${p.periodId}-${i}` });
      }
    }
    return newestFirst ? [...list].reverse() : list;
  }, [
    periods,
    selectedPeriod,
    teamFilter,
    playerFilter,
    scoringOnly,
    newestFirst,
    home,
    away,
  ]);

  if (loading && !pbpDetail) {
    return (
      <div className="section-stack">
        <div className="skeleton" style={{ height: 56 }} />
        <div className="skeleton" style={{ height: 56 }} />
        <div className="skeleton" style={{ height: 56 }} />
        <div className="skeleton" style={{ height: 56 }} />
      </div>
    );
  }

  if (!periods.length) {
    return (
      <div className="section-stack">
        <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
          {msg(
            'Play-by-play events are not available for this game yet.',
            'Für dieses Spiel sind noch keine Play-by-Play-Ereignisse verfügbar.'
          )}
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Period + Scoring + Sort Filter Strip */}
      <div className="filter-pills">
        <button
          type="button"
          className={`pill-btn ${selectedPeriod === 'all' ? 'active' : ''}`}
          onClick={() => setSelectedPeriod('all')}
        >
          {msg('All', 'Alle')}
        </button>
        {periods.map((p) => (
          <button
            key={p.periodId}
            type="button"
            className={`pill-btn ${selectedPeriod === p.periodId ? 'active' : ''}`}
            onClick={() => setSelectedPeriod(p.periodId)}
          >
            {formatPeriodShort(p.periodId)}
          </button>
        ))}

        <button
          type="button"
          className={`pill-btn ${scoringOnly ? 'active' : ''}`}
          onClick={() => setScoringOnly((v) => !v)}
        >
          {msg('Scoring Only', 'Nur Punkte')}
        </button>

        <button
          type="button"
          className="pill-btn"
          onClick={() => setNewestFirst((v) => !v)}
        >
          {newestFirst
            ? msg('Newest ↓', 'Neueste ↓')
            : msg('Oldest ↑', 'Älteste ↑')}
        </button>
      </div>

      {/* Team Pills + Player Filter Bar */}
      <div className="pbp-filter-bar">
        <div className="pbp-team-pills" role="group" aria-label={msg('Filter by team', 'Nach Team filtern')}>
          <button
            type="button"
            className={`pill-btn ${teamFilter === 'all' ? 'active' : ''}`}
            onClick={() => {
              setTeamFilter('all');
              setPlayerFilter('all');
            }}
          >
            {msg('All', 'Alle')}
          </button>
          {home && (
            <button
              type="button"
              className={`pill-btn pbp-team-pill ${teamFilter === 'home' ? 'active' : ''}`}
              onClick={() => {
                setTeamFilter('home');
                setPlayerFilter('all');
              }}
            >
              <span
                className="pbp-team-pill-dot"
                style={{ background: homeColor }}
                aria-hidden="true"
              />
              <span>{home.code || home.name}</span>
            </button>
          )}
          {away && (
            <button
              type="button"
              className={`pill-btn pbp-team-pill ${teamFilter === 'away' ? 'active' : ''}`}
              onClick={() => {
                setTeamFilter('away');
                setPlayerFilter('all');
              }}
            >
              <span
                className="pbp-team-pill-dot"
                style={{ background: awayColor }}
                aria-hidden="true"
              />
              <span>{away.code || away.name}</span>
            </button>
          )}
        </div>

        {playersInPbp.length > 0 && (
          <select
            className="url-input pbp-player-select"
            value={playerFilter}
            onChange={(e) => setPlayerFilter(e.target.value)}
            aria-label={msg('Filter by player', 'Nach Spieler filtern')}
          >
            <option value="all">{msg('All Players', 'Alle Spieler')}</option>
            {playersInPbp.map((pl) => (
              <option key={pl.id} value={pl.id}>
                {pl.bib ? `#${pl.bib} ` : ''}
                {pl.name}
                {teamFilter === 'all' && pl.teamCode ? ` (${pl.teamCode})` : ''}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="pbp-list">
        {events.length === 0 ? (
          <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-secondary)' }}>
            {msg(
              'No matching plays for the selected filter.',
              'Keine passenden Aktionen für diesen Filter.'
            )}
          </div>
        ) : (
          events.map(({ ev, rowKey }) => {
            const isHomeEv = ev.entityId && home && ev.entityId === home.entityId;
            const isAwayEv = ev.entityId && away && ev.entityId === away.entityId;
            const accent = isHomeEv ? homeColor : isAwayEv ? awayColor : '#52525b';
            const isScoring =
              (ev.eventType === '2pt' ||
                ev.eventType === '3pt' ||
                ev.eventType === 'freeThrow') &&
              ev.success === true;

            const hScore = home && ev.scores ? ev.scores[home.entityId] : undefined;
            const aScore = away && ev.scores ? ev.scores[away.entityId] : undefined;

            const matchedPlayer =
              onSelectPlayer && ev.personId
                ? playerSheetLookup.get(ev.personId)
                : undefined;

            const shot = ev.eventId ? shotByEventId.get(ev.eventId) : undefined;
            const hasShotPreview = Boolean(shot);
            const isExpanded = hasShotPreview && expandedEventKey === rowKey;

            const toggleShotPreview = () => {
              if (!hasShotPreview) return;
              setExpandedEventKey((cur) => (cur === rowKey ? null : rowKey));
            };

            const shotZoneLabel = shot
              ? (() => {
                  const zid = classifyShotZone(shot);
                  return localizeZoneLabel(
                    zid,
                    ZONE_LABEL_BY_ID.get(zid) || zid,
                    lang
                  );
                })()
              : null;

            return (
              <div
                key={rowKey}
                className={`pbp-row-wrap ${isScoring ? 'scoring' : ''} ${
                  isExpanded ? 'expanded' : ''
                }`}
              >
                <div
                  className={`pbp-item ${isScoring ? 'scoring' : ''} ${
                    hasShotPreview ? 'has-shot' : ''
                  }`}
                  onClick={hasShotPreview ? toggleShotPreview : undefined}
                >
                  <div className="pbp-clock">
                    <div>{formatClock(ev.clock)}</div>
                    <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                      {formatPeriodShort(ev.periodId)}
                    </div>
                  </div>

                  <div className="pbp-main">
                    <span className="pbp-dot" style={{ background: accent }} />
                    {ev.personImage &&
                      (matchedPlayer ? (
                        <button
                          type="button"
                          className="pbp-avatar-btn"
                          aria-label={msg(
                            `Open ${matchedPlayer.player.personName} stats`,
                            `${matchedPlayer.player.personName} Statistiken öffnen`
                          )}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectPlayer?.(
                              matchedPlayer.player,
                              matchedPlayer.team
                            );
                          }}
                        >
                          <img
                            src={ev.personImage}
                            alt=""
                            className="pbp-avatar"
                            loading="lazy"
                          />
                        </button>
                      ) : (
                        <img
                          src={ev.personImage}
                          alt=""
                          className="pbp-avatar"
                          loading="lazy"
                        />
                      ))}
                    <div className="pbp-text">
                      <div className="pbp-desc">
                        {ev.desc || ev.eventType}
                        {ev.success === true && ' ✓'}
                      </div>
                      {ev.name && (
                        <div className="pbp-player">
                          {matchedPlayer ? (
                            <button
                              type="button"
                              className="pbp-player-link"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectPlayer?.(
                                  matchedPlayer.player,
                                  matchedPlayer.team
                                );
                              }}
                            >
                              {isHomeEv ? home?.code : isAwayEv ? away?.code : ''}{' '}
                              {ev.bib ? `#${ev.bib} ` : ''}
                              {ev.name}
                            </button>
                          ) : (
                            <>
                              {isHomeEv ? home?.code : isAwayEv ? away?.code : ''}{' '}
                              {ev.bib ? `#${ev.bib} ` : ''}
                              {ev.name}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="pbp-right">
                    {hasShotPreview && (
                      <button
                        type="button"
                        className={`pbp-shot-pill ${isExpanded ? 'active' : ''}`}
                        aria-expanded={isExpanded}
                        aria-label={msg('Toggle shot location', 'Wurfposition ein-/ausblenden')}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleShotPreview();
                        }}
                      >
                        <Crosshair size={11} />
                        <span>{msg('Shot', 'Wurf')}</span>
                      </button>
                    )}
                    <div className="pbp-score">
                      {hScore != null && aScore != null ? `${hScore}-${aScore}` : ''}
                    </div>
                  </div>
                </div>

                {isExpanded && shot && (
                  <div className="pbp-shot-drawer">
                    <div className="pbp-shot-drawer-head">
                      <span className="pbp-shot-zone-label">
                        <span
                          className="pbp-team-pill-dot"
                          style={{ background: accent }}
                          aria-hidden="true"
                        />
                        {shotZoneLabel}
                      </span>
                      <span
                        className={`pbp-shot-outcome ${shot.made ? 'made' : 'missed'}`}
                      >
                        {shot.made
                          ? msg(
                              shot.isThree ? '3PT Made' : '2PT Made',
                              shot.isThree ? '3P Treffer' : '2P Treffer'
                            )
                          : msg(
                              shot.isThree ? '3PT Missed' : '2PT Missed',
                              shot.isThree ? '3P Fehlwurf' : '2P Fehlwurf'
                            )}
                      </span>
                    </div>

                    <CourtShotPlot
                      shots={[shot]}
                      homeEntityId={home?.entityId}
                      awayEntityId={away?.entityId}
                      homeColor={homeColor}
                      awayColor={awayColor}
                      homeCode={home?.code || home?.name || 'HOME'}
                      awayCode={away?.code || away?.name || 'AWAY'}
                      defaultMode="dots"
                      hideControls={true}
                      hideSummaryTiles={true}
                      compact={true}
                      showTeamLegend={false}
                    />
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

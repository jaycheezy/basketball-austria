import { useMemo, useState } from 'react';
import {
  formatClock,
  formatPeriodShort,
  normalizeTeamGlowColor,
} from '../api';
import { useI18n } from '../i18n';
import type { FixtureDetailData, PlayByPlayEvent } from '../types';

interface PlayByPlayViewProps {
  pbpDetail: FixtureDetailData | null;
  loading: boolean;
}

export function PlayByPlayView({ pbpDetail, loading }: PlayByPlayViewProps) {
  const [selectedPeriod, setSelectedPeriod] = useState<number | 'all'>('all');
  const [scoringOnly, setScoringOnly] = useState(false);
  const [newestFirst, setNewestFirst] = useState(true);
  const { msg } = useI18n();

  const fixture = pbpDetail?.fixture;
  const home = fixture?.competitors.find((c) => c.isHome) || fixture?.competitors[0];
  const away = fixture?.competitors.find((c) => !c.isHome) || fixture?.competitors[1];

  const homeColor = normalizeTeamGlowColor(home?.colors?.primary, '#ef4444');
  const awayColor = normalizeTeamGlowColor(away?.colors?.primary, '#3b82f6');

  const periods = pbpDetail?.periodData || [];

  const events = useMemo(() => {
    const list: PlayByPlayEvent[] = [];
    for (const p of periods) {
      if (selectedPeriod !== 'all' && p.periodId !== selectedPeriod) continue;
      for (const ev of p.events || []) {
        if (scoringOnly) {
          const isScoringShot =
            (ev.eventType === '2pt' || ev.eventType === '3pt' || ev.eventType === 'freeThrow') &&
            ev.success === true;
          if (!isScoringShot) continue;
        }
        list.push(ev);
      }
    }
    return newestFirst ? [...list].reverse() : list;
  }, [periods, selectedPeriod, scoringOnly, newestFirst]);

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

      <div className="pbp-list">
        {events.length === 0 ? (
          <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-secondary)' }}>
            {msg(
              'No matching plays for the selected filter.',
              'Keine passenden Aktionen für diesen Filter.'
            )}
          </div>
        ) : (
          events.map((ev) => {
            const isHomeEv = ev.entityId && home && ev.entityId === home.entityId;
            const isAwayEv = ev.entityId && away && ev.entityId === away.entityId;
            const accent = isHomeEv ? homeColor : isAwayEv ? awayColor : '#52525b';
            const isScoring =
              (ev.eventType === '2pt' || ev.eventType === '3pt' || ev.eventType === 'freeThrow') &&
              ev.success === true;

            const hScore = home && ev.scores ? ev.scores[home.entityId] : undefined;
            const aScore = away && ev.scores ? ev.scores[away.entityId] : undefined;

            return (
              <div key={ev.eventId} className={`pbp-item ${isScoring ? 'scoring' : ''}`}>
                <div className="pbp-clock">
                  <div>{formatClock(ev.clock)}</div>
                  <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                    {formatPeriodShort(ev.periodId)}
                  </div>
                </div>

                <div className="pbp-main">
                  <span className="pbp-dot" style={{ background: accent }} />
                  {ev.personImage && (
                    <img
                      src={ev.personImage}
                      alt=""
                      className="pbp-avatar"
                      loading="lazy"
                    />
                  )}
                  <div className="pbp-text">
                    <div className="pbp-desc">
                      {ev.desc || ev.eventType}
                      {ev.success === true && ' ✓'}
                    </div>
                    {ev.name && (
                      <div className="pbp-player">
                        {isHomeEv ? home?.code : isAwayEv ? away?.code : ''}{' '}
                        {ev.bib ? `#${ev.bib} ` : ''}
                        {ev.name}
                      </div>
                    )}
                  </div>
                </div>

                <div className="pbp-score">
                  {hScore != null && aScore != null ? `${hScore}-${aScore}` : ''}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

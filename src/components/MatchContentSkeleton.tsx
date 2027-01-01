import type { MatchTab } from '../routing';

interface MatchContentSkeletonProps {
  tab: MatchTab;
}

function BoxScoreSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading box score">
      <div className="box-team-header">
        <div className="box-team-title">
          <span className="skeleton" style={{ width: 22, height: 22, borderRadius: 999 }} />
          <span className="skeleton" style={{ width: 132, height: 18, borderRadius: 6 }} />
        </div>
        <div className="all-stats-toggle" style={{ opacity: 0.6 }}>
          <span className="skeleton" style={{ width: 52, height: 14, borderRadius: 4 }} />
          <span className="skeleton" style={{ width: 42, height: 24, borderRadius: 999 }} />
        </div>
      </div>

      <div className="box-table-scroller">
        <div className="skeleton-table-section">
          <div className="skeleton-table-row head">
            <span className="skeleton" style={{ width: 64, height: 10 }} />
            <div className="skeleton-table-cols">
              {Array.from({ length: 6 }).map((_, i) => (
                <span key={i} className="skeleton" style={{ width: 24, height: 10 }} />
              ))}
            </div>
          </div>
          {Array.from({ length: 5 }).map((_, r) => (
            <div key={r} className="skeleton-table-row">
              <span
                className="skeleton"
                style={{ width: 88 + (r % 3) * 18, height: 13, borderRadius: 4 }}
              />
              <div className="skeleton-table-cols">
                {Array.from({ length: 6 }).map((__, c) => (
                  <span
                    key={c}
                    className="skeleton"
                    style={{ width: c === 2 ? 30 : 22, height: 12, borderRadius: 4 }}
                  />
                ))}
              </div>
            </div>
          ))}

          <div className="skeleton-table-row head" style={{ marginTop: 2 }}>
            <span className="skeleton" style={{ width: 48, height: 10 }} />
            <div className="skeleton-table-cols">
              {Array.from({ length: 6 }).map((_, i) => (
                <span key={i} className="skeleton" style={{ width: 24, height: 10 }} />
              ))}
            </div>
          </div>
          {Array.from({ length: 4 }).map((_, r) => (
            <div key={r} className="skeleton-table-row">
              <span
                className="skeleton"
                style={{ width: 78 + (r % 2) * 24, height: 13, borderRadius: 4 }}
              />
              <div className="skeleton-table-cols">
                {Array.from({ length: 6 }).map((__, c) => (
                  <span
                    key={c}
                    className="skeleton"
                    style={{ width: c === 2 ? 30 : 22, height: 12, borderRadius: 4 }}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function MatchContentSkeleton({ tab }: MatchContentSkeletonProps) {
  if (tab === 'boxscore') {
    return <BoxScoreSkeleton />;
  }

  if (tab === 'shotchart') {
    return (
      <div className="section-stack" aria-busy="true" aria-label="Loading shot chart">
        <div className="skeleton" style={{ height: 40, borderRadius: 10 }} />
        <div className="skeleton" style={{ height: 320, borderRadius: 14 }} />
        <div className="skeleton" style={{ height: 84, borderRadius: 12 }} />
      </div>
    );
  }

  if (tab === 'pbp') {
    return (
      <div className="section-stack" aria-busy="true" aria-label="Loading play-by-play">
        <div className="skeleton" style={{ height: 38, borderRadius: 10 }} />
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="skeleton" style={{ height: 52, borderRadius: 10 }} />
        ))}
      </div>
    );
  }

  return (
    <div className="section-stack" aria-busy="true" aria-label="Loading game details">
      <div className="skeleton" style={{ height: 156, borderRadius: 14 }} />
      <div className="skeleton" style={{ height: 112, borderRadius: 14 }} />
      <div className="skeleton" style={{ height: 140, borderRadius: 14 }} />
    </div>
  );
}

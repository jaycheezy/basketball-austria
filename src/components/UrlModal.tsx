import { useState } from 'react';
import { X } from 'lucide-react';
import { parseBasketballAustriaInput, type DecodedWidgetState } from '../api';

interface UrlModalProps {
  open: boolean;
  onClose: () => void;
  onLoadDecoded: (decoded: DecodedWidgetState) => void;
}

const SAMPLE_SCHEDULED_URL =
  'https://basketballaustria.at/bsl/saison/spielplan?%7Ew=f%7EeJwly0sKQjEMQNGtPDI2kLb2E2fuwQ00TQIPnLUjxb1rcXjh3DdMuB3gmV2FDGuTiiF4wM4ckVR99JRNGsHlgOfGanh_7PJdVyEuQdtvHeW_ipWEVj1GIymc08avjefq65zrHBM-X5EzIB0';

const SAMPLE_FINISHED_ID = '0517454f-78c6-11f1-b268-fd479e7dc565';

export function UrlModal({ open, onClose, onLoadDecoded }: UrlModalProps) {
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const decoded = parseBasketballAustriaInput(input);
    if (!decoded || (!decoded.fixtureId && !decoded.entityId && !decoded.personId)) {
      setError(
        'Could not find a game, team, or player ID. Paste a full basketballaustria.at URL (with ?~w=...) or a fixture UUID.'
      );
      return;
    }
    setError(null);
    setInput('');
    onLoadDecoded(decoded);
    onClose();
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 12,
          }}
        >
          <div style={{ fontSize: 16, fontWeight: 700 }}>
            Open Basketball Austria Game Link
          </div>
          <button type="button" className="circle-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 0 }}>
          Paste any <code style={{ color: '#e5e7eb' }}>basketballaustria.at</code> game or
          box score link (containing <code style={{ color: '#e5e7eb' }}>?~w=f~...</code>) or
          a fixture UUID to render it cleanly here.
        </p>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <input
            type="text"
            className="url-input"
            placeholder="https://basketballaustria.at/bsl/saison/spielplan?~w=f~..."
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              setError(null);
            }}
            autoFocus
          />

          {error && (
            <div style={{ fontSize: 12, color: '#f87171' }}>{error}</div>
          )}

          <button type="submit" className="primary-btn">
            Load Box Score
          </button>
        </form>

        <div style={{ marginTop: 16, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
          <div
            style={{
              fontSize: 11,
              fontWeight: 700,
              color: 'var(--text-secondary)',
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              marginBottom: 8,
            }}
          >
            Quick Samples
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button
              type="button"
              className="secondary-btn"
              style={{ textAlign: 'left' }}
              onClick={() => {
                onLoadDecoded({ pageType: 'f', fixtureId: SAMPLE_FINISHED_ID });
                onClose();
              }}
            >
              Swans Gmunden 77 – 84 Kufstein Towers (Final Box Score)
            </button>
            <button
              type="button"
              className="secondary-btn"
              style={{ textAlign: 'left' }}
              onClick={() => {
                const d = parseBasketballAustriaInput(SAMPLE_SCHEDULED_URL);
                if (d) onLoadDecoded(d);
                onClose();
              }}
            >
              Flyers Wels vs Kufstein Towers (Your pasted Jan 2 link)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

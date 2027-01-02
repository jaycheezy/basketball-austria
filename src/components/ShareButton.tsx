import { useState } from 'react';
import { Check, Share2 } from 'lucide-react';
import { useI18n } from '../i18n';
import { shareOrCopyPage } from '../metadata';

interface ShareButtonProps {
  shareTitle?: string;
  shareText?: string;
  url?: string;
  compactIconOnly?: boolean;
}

/** Share or copy the canonical URL for the active page. */
export function ShareButton({
  shareTitle,
  shareText,
  url,
  compactIconOnly = false,
}: ShareButtonProps) {
  const [copied, setCopied] = useState(false);
  const { msg } = useI18n();

  const handleClick = async () => {
    const res = await shareOrCopyPage({ shareTitle, shareText, url });
    if (res === 'copied') {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  if (compactIconOnly) {
    return (
      <button
        type="button"
        className="icon-pill-btn"
        onClick={handleClick}
        aria-label={
          copied ? msg('Link copied', 'Link kopiert') : msg('Share link', 'Link teilen')
        }
        title={
          copied
            ? msg('Copied!', 'Kopiert!')
            : msg('Share or copy link', 'Link teilen oder kopieren')
        }
      >
        {copied ? <Check size={15} color="#4ade80" /> : <Share2 size={15} />}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label={
        copied
          ? msg('Link copied', 'Link kopiert')
          : msg('Share page link', 'Seitenlink teilen')
      }
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        padding: '4px 10px',
        borderRadius: 999,
        background: 'rgba(255,255,255,0.08)',
        border: '1px solid var(--border)',
        fontSize: 11.5,
        fontWeight: 600,
        color: copied ? '#4ade80' : 'var(--text-secondary)',
      }}
    >
      {copied ? <Check size={12} /> : <Share2 size={12} />}
      <span>{copied ? msg('Copied', 'Kopiert') : msg('Share', 'Teilen')}</span>
    </button>
  );
}

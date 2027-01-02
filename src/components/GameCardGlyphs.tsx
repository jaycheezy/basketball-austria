interface GlyphProps {
  size?: number;
  className?: string;
}

/** Custom duo-tone flame glyph representing the Game Takeover share card */
export function TakeoverGlyph({ size = 13, className }: GlyphProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={className}
      style={{ flexShrink: 0, display: 'block' }}
    >
      <path
        d="M8.8 1.5C9.2 4 12.6 5.5 12.6 9.3C12.6 12.1 10.6 14.3 8 14.3C5.4 14.3 3.4 12.1 3.4 9.3C3.4 7.4 4.4 5.8 5.6 4.8C5.5 6.2 6.2 7.1 7 7.5C6.7 5.1 7.5 3 8.8 1.5Z"
        fill="currentColor"
        fillOpacity="0.24"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M8.1 8.1C8.9 9.1 9.8 10 9.8 11.2C9.8 12.2 9 13 8 13C7 13 6.2 12.2 6.2 11.2C6.2 10.2 7.1 9.3 8.1 8.1Z"
        fill="currentColor"
      />
    </svg>
  );
}

/** Custom duo-tone 2.5D shot arc & hoop glyph representing the Shot Cast share card */
export function ShotCastGlyph({ size = 13, className }: GlyphProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={className}
      style={{ flexShrink: 0, display: 'block' }}
    >
      <circle cx="2.7" cy="12.2" r="1.5" fill="currentColor" />
      <path
        d="M3.2 11C4.5 3.6 9.4 2.1 12.5 6.8"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <ellipse
        cx="12.4"
        cy="9.2"
        rx="2.3"
        ry="1.25"
        stroke="currentColor"
        strokeWidth="1.35"
      />
      <path
        d="M10.7 10L11.3 12.8M14.1 10L13.5 12.8"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinecap="round"
        opacity="0.72"
      />
    </svg>
  );
}

/** Custom duo-tone assist network glyph representing the Floor General share card */
export function FloorGeneralGlyph({ size = 13, className }: GlyphProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={className}
      style={{ flexShrink: 0, display: 'block' }}
    >
      <circle
        cx="3.3"
        cy="8"
        r="2.1"
        fill="currentColor"
        fillOpacity="0.25"
        stroke="currentColor"
        strokeWidth="1.45"
      />
      <path
        d="M5.4 7.3C7.6 5.2 9.4 4.1 11.4 3.9M5.4 8.7C7.6 10.8 9.4 11.9 11.4 12.1"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
      />
      <circle cx="12.7" cy="3.8" r="1.65" fill="currentColor" />
      <circle cx="12.7" cy="12.2" r="1.65" fill="currentColor" />
    </svg>
  );
}

/** Custom duo-tone rim-shield glyph representing the Paint & Glass share card */
export function PaintGlassGlyph({ size = 13, className }: GlyphProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={className}
      style={{ flexShrink: 0, display: 'block' }}
    >
      <path
        d="M8 1.6L13.2 3.7V7.7C13.2 11.1 11 13.4 8 14.5C5 13.4 2.8 11.1 2.8 7.7V3.7L8 1.6Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinejoin="round"
      />
      <path
        d="M5.6 5.6H10.4"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle
        cx="8"
        cy="8.8"
        r="2"
        stroke="currentColor"
        strokeWidth="1.4"
      />
    </svg>
  );
}

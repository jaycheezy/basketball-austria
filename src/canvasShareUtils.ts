/**
 * Shared canvas asset loading and PNG share/download/copy helpers
 * used across Player Game Cards, Final Score Cards, and Player Season Cards.
 */

export function loadImageElement(
  src: string,
  useCrossOrigin: boolean
): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (useCrossOrigin) {
      img.crossOrigin = 'anonymous';
    }
    img.decoding = 'async';
    img.onload = () => {
      if (img.naturalWidth > 0) {
        resolve(img);
      } else {
        reject(new Error('Empty image'));
      }
    };
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = src;
  });
}

/**
 * Loads an external portrait or team logo safely for canvas export without tainting the canvas.
 * Tries direct CORS first, then falls back to same-origin /api/img-proxy.
 */
export async function loadCanvasSafeImage(
  rawUrl: string | null | undefined
): Promise<HTMLImageElement | null> {
  if (!rawUrl) return null;
  try {
    return await loadImageElement(rawUrl, true);
  } catch {
    // Fall through to allowlisted same-origin proxy
  }
  try {
    const proxyUrl = `/api/img-proxy?url=${encodeURIComponent(rawUrl)}`;
    return await loadImageElement(proxyUrl, false);
  } catch {
    return null;
  }
}

export function slugifyFilenamePart(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), 'image/png');
    } catch {
      resolve(null);
    }
  });
}

export function detectFileShareSupport(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  if (typeof navigator.canShare !== 'function') return false;
  try {
    const probe = new File([new Uint8Array([1])], 'card.png', { type: 'image/png' });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

export function detectImageClipboardSupport(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.ClipboardItem !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.clipboard?.write === 'function'
  );
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

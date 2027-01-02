import type { PlayerGameCardData } from './gameCardMetrics';
import {
  ANIMATED_CARD_DURATION_MS,
  createAnimatedCardSession,
} from './gameCardAnimator';
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  type GameCardVariant,
  type RenderGameCardOptions,
} from './gameCardRenderer';

export type AnimatedExportFormat = 'mp4' | 'gif';

export interface AnimatedExportCapabilities {
  canExportMp4: boolean;
  canShareMp4: boolean;
  canShareGif: boolean;
  preferredFormat: AnimatedExportFormat;
}

export interface ExportAnimatedCardOptions
  extends RenderGameCardOptions {
  variant: GameCardVariant;
  format: AnimatedExportFormat;
  onProgress?: (progress01: number) => void;
  signal?: AbortSignal;
}

export interface ExportAnimatedCardResult {
  blob: Blob;
  format: AnimatedExportFormat;
  mimeType: 'video/mp4' | 'image/gif';
  extension: 'mp4' | 'gif';
  width: number;
  height: number;
  fps: number;
  durationMs: number;
}

const MP4_WIDTH = 720;
const MP4_HEIGHT = 900;
const MP4_FPS = 30;

const GIF_WIDTH = 480;
const GIF_HEIGHT = 600;
const GIF_FPS = 15;

let cachedMp4Support: Promise<boolean> | null = null;

function canShareMime(filename: string, mimeType: string): boolean {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.share !== 'function' ||
    typeof navigator.canShare !== 'function'
  ) {
    return false;
  }
  try {
    const probe = new File([new Uint8Array([1])], filename, { type: mimeType });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

export async function canBrowserEncodeMp4(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof VideoEncoder === 'undefined') {
    return false;
  }
  if (!cachedMp4Support) {
    cachedMp4Support = (async () => {
      try {
        const { canEncodeVideo } = await import('mediabunny');
        return await canEncodeVideo('avc', {
          width: MP4_WIDTH,
          height: MP4_HEIGHT,
          frameRate: MP4_FPS,
        });
      } catch {
        return false;
      }
    })();
  }
  return cachedMp4Support;
}

export async function detectAnimatedExportCapabilities(): Promise<AnimatedExportCapabilities> {
  const canExportMp4 = await canBrowserEncodeMp4();
  const canShareMp4 = canShareMime('card.mp4', 'video/mp4');
  const canShareGif = canShareMime('card.gif', 'image/gif');
  return {
    canExportMp4,
    canShareMp4,
    canShareGif,
    preferredFormat: canExportMp4 ? 'mp4' : 'gif',
  };
}

function createAbortError(): Error {
  const err = new Error('Export cancelled');
  err.name = 'AbortError';
  return err;
}

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

function createScaledRenderPipeline(width: number, height: number) {
  const fullCanvas = document.createElement('canvas');
  fullCanvas.width = CARD_WIDTH;
  fullCanvas.height = CARD_HEIGHT;
  const fullCtx = fullCanvas.getContext('2d');

  const outCanvas = document.createElement('canvas');
  outCanvas.width = width;
  outCanvas.height = height;
  const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });

  if (!fullCtx || !outCtx) {
    throw new Error('Unable to initialize export canvas context');
  }
  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = 'high';

  return {
    fullCanvas,
    fullCtx,
    outCanvas,
    outCtx,
    dispose: () => {
      fullCanvas.width = 0;
      fullCanvas.height = 0;
      outCanvas.width = 0;
      outCanvas.height = 0;
    },
  };
}

async function encodeAnimatedMp4(
  data: PlayerGameCardData,
  options: ExportAnimatedCardOptions
): Promise<ExportAnimatedCardResult> {
  const {
    Output,
    Mp4OutputFormat,
    BufferTarget,
    CanvasSource,
    QUALITY_HIGH,
  } = await import('mediabunny');

  const session = createAnimatedCardSession(data, options);
  const pipeline = createScaledRenderPipeline(MP4_WIDTH, MP4_HEIGHT);
  const target = new BufferTarget();
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
    target,
  });

  const durationMs = session.durationMs || ANIMATED_CARD_DURATION_MS;
  const totalFrames = Math.round((durationMs / 1000) * MP4_FPS);
  const frameDurationSec = 1 / MP4_FPS;

  const videoSource = new CanvasSource(pipeline.outCanvas, {
    codec: 'avc',
    quality: QUALITY_HIGH,
    keyFrameInterval: 1.5,
  });
  output.addVideoTrack(videoSource, { frameRate: MP4_FPS });

  try {
    await output.start();
    for (let i = 0; i < totalFrames; i++) {
      if (options.signal?.aborted) {
        await output.cancel();
        throw createAbortError();
      }
      const timeMs =
        i === totalFrames - 1
          ? durationMs
          : (i / Math.max(1, totalFrames - 1)) * durationMs;

      session.renderFrameToContext(pipeline.fullCtx, timeMs);
      pipeline.outCtx.clearRect(0, 0, MP4_WIDTH, MP4_HEIGHT);
      pipeline.outCtx.drawImage(
        pipeline.fullCanvas,
        0,
        0,
        CARD_WIDTH,
        CARD_HEIGHT,
        0,
        0,
        MP4_WIDTH,
        MP4_HEIGHT
      );

      await videoSource.add(i * frameDurationSec, frameDurationSec, {
        keyFrame: i === 0,
      });

      if (i % 4 === 0 || i === totalFrames - 1) {
        options.onProgress?.((i + 1) / (totalFrames + 4));
      }
    }

    videoSource.close();
    await output.finalize();
    if (options.signal?.aborted) {
      throw createAbortError();
    }
    if (!target.buffer) {
      throw new Error('MP4 encoder produced an empty buffer');
    }

    options.onProgress?.(1);
    return {
      blob: new Blob([target.buffer], { type: 'video/mp4' }),
      format: 'mp4',
      mimeType: 'video/mp4',
      extension: 'mp4',
      width: MP4_WIDTH,
      height: MP4_HEIGHT,
      fps: MP4_FPS,
      durationMs,
    };
  } catch (err) {
    if (output.state === 'started') {
      try {
        await output.cancel();
      } catch {
        // Ignore cleanup cancel error
      }
    }
    throw err;
  } finally {
    session.dispose();
    pipeline.dispose();
  }
}

async function encodeAnimatedGif(
  data: PlayerGameCardData,
  options: ExportAnimatedCardOptions
): Promise<ExportAnimatedCardResult> {
  const { GIFEncoder, quantize, applyPalette } = await import('gifenc');

  const session = createAnimatedCardSession(data, options);
  const pipeline = createScaledRenderPipeline(GIF_WIDTH, GIF_HEIGHT);
  const durationMs = session.durationMs || ANIMATED_CARD_DURATION_MS;
  const totalFrames = Math.round((durationMs / 1000) * GIF_FPS);
  const frameDelayMs = Math.round(1000 / GIF_FPS);

  try {
    const drawScaledFrame = (timeMs: number): Uint8ClampedArray => {
      session.renderFrameToContext(pipeline.fullCtx, timeMs);
      pipeline.outCtx.clearRect(0, 0, GIF_WIDTH, GIF_HEIGHT);
      pipeline.outCtx.drawImage(
        pipeline.fullCanvas,
        0,
        0,
        CARD_WIDTH,
        CARD_HEIGHT,
        0,
        0,
        GIF_WIDTH,
        GIF_HEIGHT
      );
      return pipeline.outCtx.getImageData(0, 0, GIF_WIDTH, GIF_HEIGHT).data;
    };

    // Build a single rich global 256-color palette sampled across mid-game, clutch flash, and final poster
    // so glowing blooms and dark gradients don't flicker between frames.
    const sampleTimes = [
      durationMs * 0.35,
      durationMs * 0.62,
      durationMs * 0.92,
    ];
    const stride = 4; // Sample every 4th pixel per reference frame
    const pixelsPerFrame = Math.ceil((GIF_WIDTH * GIF_HEIGHT) / stride);
    const sampleRgba = new Uint8Array(pixelsPerFrame * sampleTimes.length * 4);
    let writeOffset = 0;

    for (const st of sampleTimes) {
      if (options.signal?.aborted) throw createAbortError();
      const raw = drawScaledFrame(st);
      for (let p = 0; p < raw.length; p += stride * 4) {
        sampleRgba[writeOffset++] = raw[p];
        sampleRgba[writeOffset++] = raw[p + 1];
        sampleRgba[writeOffset++] = raw[p + 2];
        sampleRgba[writeOffset++] = 255;
      }
    }

    const palette = quantize(sampleRgba.subarray(0, writeOffset), 256, {
      format: 'rgb565',
    });
    const gif = GIFEncoder();

    for (let i = 0; i < totalFrames; i++) {
      if (options.signal?.aborted) throw createAbortError();
      const timeMs =
        i === totalFrames - 1
          ? durationMs
          : (i / Math.max(1, totalFrames - 1)) * durationMs;
      const rgbaBytes = drawScaledFrame(timeMs);
      const indexed = applyPalette(rgbaBytes, palette, 'rgb565');

      gif.writeFrame(indexed, GIF_WIDTH, GIF_HEIGHT, {
        palette: i === 0 ? palette : undefined,
        delay: frameDelayMs,
        repeat: 0,
      });

      if (i % 3 === 0 || i === totalFrames - 1) {
        options.onProgress?.((i + 1) / totalFrames);
        await yieldToUi();
      }
    }

    gif.finish();
    const bytes = gif.bytes();
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    options.onProgress?.(1);

    return {
      blob: new Blob([copy.buffer], { type: 'image/gif' }),
      format: 'gif',
      mimeType: 'image/gif',
      extension: 'gif',
      width: GIF_WIDTH,
      height: GIF_HEIGHT,
      fps: GIF_FPS,
      durationMs,
    };
  } finally {
    session.dispose();
    pipeline.dispose();
  }
}

export async function exportAnimatedGameCard(
  data: PlayerGameCardData,
  options: ExportAnimatedCardOptions
): Promise<ExportAnimatedCardResult> {
  if (options.format === 'mp4') {
    const supported = await canBrowserEncodeMp4();
    if (supported) {
      return encodeAnimatedMp4(data, options);
    }
    // Graceful fallback if WebCodecs AVC is unavailable
    return encodeAnimatedGif(data, { ...options, format: 'gif' });
  }
  return encodeAnimatedGif(data, options);
}

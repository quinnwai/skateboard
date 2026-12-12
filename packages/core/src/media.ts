import {
  ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output, canEncodeVideo,
} from 'mediabunny';

export type VideoResult = {
  blob: Blob;
  type: 'video/mp4';
  durationSec: number;
  width: number;
  height: number;
  /** True when the audio track could not be encoded by this browser and was dropped. */
  audioDropped: boolean;
};

export type VideoOptions = {
  /** Short side in pixels (720 for 720p). */
  shortSide: number;
  bitrate: number;
  maxSeconds: number;
  onProgress?: (fraction: number) => void;
};

export const DEFAULT_VIDEO: VideoOptions = { shortSide: 720, bitrate: 1_500_000, maxSeconds: 60 };

/** Whether this browser can re-encode video at all (WebCodecs H.264). */
export async function canTranscode(): Promise<boolean> {
  try {
    return typeof VideoEncoder !== 'undefined' && (await canEncodeVideo('avc', { width: 1280, height: 720 }));
  } catch {
    return false;
  }
}

/**
 * Re-encode any phone video (.mov, .mp4, .webm) to a small 720p mp4 in the
 * browser (PRD D11). Uses the browser's own encoder: no wasm download.
 */
export async function transcodeVideo(file: Blob, opts: VideoOptions = DEFAULT_VIDEO): Promise<VideoResult> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw new Error('This file has no video track.');
  const duration = await input.computeDuration();
  const w = track.displayWidth;
  const h = track.displayHeight;
  const scale = Math.min(1, opts.shortSide / Math.min(w, h));
  // Encoders need even sizes.
  const outW = Math.max(2, Math.round((w * scale) / 2) * 2);
  const outH = Math.max(2, Math.round((h * scale) / 2) * 2);

  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const conversion = await Conversion.init({
    input,
    output,
    tracks: 'primary',
    video: { width: outW, height: outH, fit: 'contain', codec: 'avc', bitrate: opts.bitrate, forceTranscode: true, frameRate: 30 },
    audio: { codec: 'aac', bitrate: 96_000 },
    trim: duration > opts.maxSeconds ? { start: 0, end: opts.maxSeconds } : undefined,
    showWarnings: false,
  });
  if (!conversion.isValid) {
    throw new Error('This browser cannot convert this video. Try a screen recording, or a different phone.');
  }
  const audioDropped = conversion.discardedTracks.some((d) => d.track.type === 'audio');
  if (opts.onProgress) conversion.onProgress = (p) => opts.onProgress!(p);
  await conversion.execute();
  const buffer = (output.target as BufferTarget).buffer;
  if (!buffer) throw new Error('Conversion produced no file.');
  return {
    blob: new Blob([buffer], { type: 'video/mp4' }),
    type: 'video/mp4',
    durationSec: Math.min(duration, opts.maxSeconds),
    width: outW,
    height: outH,
    audioDropped,
  };
}

/** Read duration and size of a video the browser can play, without converting it. */
export function probeVideo(blob: Blob): Promise<{ durationSec: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    v.src = URL.createObjectURL(blob);
    v.onloadedmetadata = () => {
      resolve({ durationSec: v.duration, width: v.videoWidth, height: v.videoHeight });
      URL.revokeObjectURL(v.src);
    };
    v.onerror = () => reject(new Error('This video cannot be played in this browser.'));
  });
}

/** A small jpeg poster frame for cards and the feed. */
export function posterFrame(video: Blob, atSec = 0.5, maxSide = 480): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.src = URL.createObjectURL(video);
    const fail = () => reject(new Error('Could not read a frame from this video.'));
    v.onerror = fail;
    v.onloadeddata = () => {
      v.currentTime = Math.min(atSec, Math.max(0, v.duration - 0.05));
    };
    v.onseeked = () => {
      const s = Math.min(1, maxSide / Math.max(v.videoWidth, v.videoHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(v.videoWidth * s);
      c.height = Math.round(v.videoHeight * s);
      c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
      c.toBlob((b) => {
        URL.revokeObjectURL(v.src);
        b ? resolve(b) : fail();
      }, 'image/jpeg', 0.8);
    };
  });
}

/**
 * Convert a photo (HEIC where the browser can decode it, or a large jpeg/png)
 * to a jpeg at most maxSide on its long edge.
 */
export async function convertImage(file: Blob, maxSide = 2048): Promise<{ blob: Blob; width: number; height: number }> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    throw new Error('This browser cannot open this photo. On iPhone, set Camera › Formats to "Most Compatible", or send it as a screenshot.');
  }
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s);
  c.height = Math.round(bmp.height * s);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.85));
  if (!blob) throw new Error('Could not convert this photo.');
  return { blob, width: c.width, height: c.height };
}

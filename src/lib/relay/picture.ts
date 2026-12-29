export const PICTURE_QUALITIES = ["480", "540", "720", "1080"] as const;
export type PictureQuality = (typeof PICTURE_QUALITIES)[number];

/** Bill the short edge of the frame that was actually sent. A larger picture never falls into a cheaper tier. */
export function qualityFromFrame(width: number, height: number): PictureQuality | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 16 || height < 16) return null;
  const edge = Math.min(width, height);
  if (edge <= 480) return "480";
  if (edge <= 540) return "540";
  if (edge <= 720) return "720";
  return "1080";
}

/** Bill the bitrate that arrived, so a 1080p stream cannot be priced as 480p. */
export function qualityFromBitrate(bytes: number, elapsedMs: number): PictureQuality | null {
  if (!Number.isFinite(bytes) || !Number.isFinite(elapsedMs) || bytes < 1 || elapsedMs < 500) return null;
  const mbps = (bytes * 8) / (elapsedMs / 1000) / 1_000_000;
  if (mbps >= 3.5) return "1080";
  if (mbps >= 1.6) return "720";
  if (mbps >= 0.9) return "540";
  return "480";
}

export function higherQuality(current: PictureQuality, measured: PictureQuality | null): PictureQuality {
  if (!measured) return current;
  return Number(measured) > Number(current) ? measured : current;
}

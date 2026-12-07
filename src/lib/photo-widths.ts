// The widths a photo is made at (#220), shared by servePhoto() (src/lib/photo.ts)
// and the Markdown body step (src/lib/markdown-photos.ts, #888): a short
// ladder up to twice `widest` (for sharp screens), never wider than the upload.
export const LADDER = [320, 480, 640, 960, 1280, 1920, 2560];

export function photoWidths(widest: number, uploadWidth = Number.POSITIVE_INFINITY): number[] {
  const top = Math.min(widest * 2, uploadWidth);
  return [...new Set([...LADDER.filter((w) => w < top), top])];
}

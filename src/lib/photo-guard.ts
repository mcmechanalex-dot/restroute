const BLOCKED_NAME = /\b(nude|nudes|naked|nsfw|xxx|porn|penis|vagina|genitals?|boobs|dick|pussy)\b/i;

export function skinStats(pixels: Uint8ClampedArray, width: number, height: number) {
  let skin = 0;
  let center = 0;
  let centerCount = 0;
  const x0 = Math.floor(width * 0.3);
  const x1 = Math.floor(width * 0.7);
  const y0 = Math.floor(height * 0.25);
  const y1 = Math.floor(height * 0.8);
  const total = width * height;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = (y * width + x) * 4;
      const r = pixels[index];
      const g = pixels[index + 1];
      const b = pixels[index + 2];
      const yv = 0.299 * r + 0.587 * g + 0.114 * b;
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      const match = yv > 80 && cb > 77 && cb < 127 && cr > 133 && cr < 173;
      if (!match) continue;
      skin += 1;
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) center += 1;
    }
    if (y >= y0 && y <= y1) centerCount += x1 - x0 + 1;
  }
  return {
    overall: total ? skin / total : 0,
    center: centerCount ? center / centerCount : 0,
  };
}

export function decidePhoto(name: string, stats: { overall: number; center: number }) {
  if (BLOCKED_NAME.test(name)) {
    return { ok: false as const, reason: "That file name is not allowed. Add a photo of the stop itself." };
  }
  if (stats.overall > 0.55 || (stats.overall > 0.34 && stats.center > 0.62)) {
    return { ok: false as const, reason: "That photo was not kept. RestRoute only stores pictures of the stop, not close-ups of people." };
  }
  return { ok: true as const };
}

export async function reviewPhoto(file: File): Promise<{ ok: true; dataUrl: string } | { ok: false; reason: string }> {
  if (!file.type.startsWith("image/")) return { ok: false, reason: "Choose a photo of the stop." };
  if (file.size > 12_000_000) return { ok: false, reason: "That photo is too large." };
  const named = decidePhoto(file.name, { overall: 0, center: 0 });
  if (!named.ok && BLOCKED_NAME.test(file.name)) return named;
  const bitmap = await createImageBitmap(file);
  const width = 96;
  const height = Math.max(1, Math.round((bitmap.height / bitmap.width) * width));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return { ok: false, reason: "This photo could not be checked." };
  context.drawImage(bitmap, 0, 0, width, height);
  const stats = skinStats(context.getImageData(0, 0, width, height).data, width, height);
  const decision = decidePhoto(file.name, stats);
  if (!decision.ok) return decision;
  const out = document.createElement("canvas");
  const scale = Math.min(1, 960 / Math.max(bitmap.width, bitmap.height));
  out.width = Math.max(1, Math.round(bitmap.width * scale));
  out.height = Math.max(1, Math.round(bitmap.height * scale));
  out.getContext("2d")?.drawImage(bitmap, 0, 0, out.width, out.height);
  bitmap.close();
  return { ok: true, dataUrl: out.toDataURL("image/jpeg", 0.72) };
}

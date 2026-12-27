/**
 * Color scopes of a frame, as in a grading suite: a luma waveform (brightness by column), a
 * vectorscope (hue and saturation, Rec. 709 Cb/Cr) and an RGB histogram. Pure counting over
 * RGBA pixels, so they are cheap on a downscaled copy of the preview and easy to test.
 */

export interface ScopeData {
  width: number;
  /** Count per (column, level): `waveform[level * width + column]`, level 0 = black. */
  waveform: Uint32Array;
  /** Count per cell of a `vectorSize` square, center = no color. */
  vector: Uint32Array;
  vectorSize: number;
  histogram: { r: Uint32Array; g: Uint32Array; b: Uint32Array; luma: Uint32Array };
  /** Share of pixels at 0 or 255 luma (crushed blacks / clipped whites). */
  clipped: { blacks: number; whites: number };
}

const luma709 = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export function computeScopes(pixels: Uint8ClampedArray, width: number, height: number, vectorSize = 128): ScopeData {
  const waveform = new Uint32Array(256 * width);
  const vector = new Uint32Array(vectorSize * vectorSize);
  const r = new Uint32Array(256);
  const g = new Uint32Array(256);
  const b = new Uint32Array(256);
  const luma = new Uint32Array(256);
  let blacks = 0;
  let whites = 0;
  let counted = 0;
  const half = (vectorSize - 1) / 2;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      if (pixels[index + 3] === 0) {
        continue;
      }
      const red = pixels[index];
      const green = pixels[index + 1];
      const blue = pixels[index + 2];
      const level = Math.min(255, Math.round(luma709(red, green, blue)));
      counted += 1;
      r[red] += 1;
      g[green] += 1;
      b[blue] += 1;
      luma[level] += 1;
      waveform[level * width + x] += 1;
      if (level <= 1) {
        blacks += 1;
      } else if (level >= 254) {
        whites += 1;
      }
      // Rec. 709 chroma, -0.5..0.5, scaled so full saturation reaches the edge of the circle.
      const cb = (blue - level) / 1.8556 / 255;
      const cr = (red - level) / 1.5748 / 255;
      const vx = Math.round(half + cb * 2 * half);
      const vy = Math.round(half - cr * 2 * half);
      if (vx >= 0 && vx < vectorSize && vy >= 0 && vy < vectorSize) {
        vector[vy * vectorSize + vx] += 1;
      }
    }
  }
  const total = Math.max(1, counted);
  return { width, waveform, vector, vectorSize, histogram: { r, g, b, luma }, clipped: { blacks: blacks / total, whites: whites / total } };
}

/** Log-ish brightness for a count, so sparse traces still show. */
const glow = (count: number, peak: number) => (count === 0 ? 0 : Math.min(1, 0.25 + 0.75 * Math.sqrt(count / Math.max(1, peak))));

export function drawWaveform(ctx: CanvasRenderingContext2D, data: ScopeData) {
  const { width: w, height: h } = ctx.canvas;
  ctx.fillStyle = '#050608';
  ctx.fillRect(0, 0, w, h);
  const image = ctx.createImageData(data.width, 256);
  let peak = 1;
  for (const count of data.waveform) peak = Math.max(peak, count);
  for (let level = 0; level < 256; level += 1) {
    for (let x = 0; x < data.width; x += 1) {
      const value = glow(data.waveform[level * data.width + x], peak);
      const index = ((255 - level) * data.width + x) * 4;
      image.data[index] = 80 * value;
      image.data[index + 1] = 255 * value;
      image.data[index + 2] = 140 * value;
      image.data[index + 3] = 255;
    }
  }
  const buffer = new OffscreenCanvas(data.width, 256);
  buffer.getContext('2d')!.putImageData(image, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(buffer, 0, 0, w, h);
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.font = '9px ui-monospace, monospace';
  for (const mark of [0, 25, 50, 75, 100]) {
    const y = Math.round(h - (mark / 100) * (h - 1)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
    ctx.fillText(String(mark), 2, Math.min(h - 2, Math.max(9, y - 2)));
  }
}

/** Hue targets of a vectorscope graticule (75% bars), in Cb/Cr. */
const TARGETS: Array<[string, number, number, number]> = [
  ['R', 191, 0, 0],
  ['Mg', 191, 0, 191],
  ['B', 0, 0, 191],
  ['Cy', 0, 191, 191],
  ['G', 0, 191, 0],
  ['Yl', 191, 191, 0],
];

export function drawVectorscope(ctx: CanvasRenderingContext2D, data: ScopeData) {
  const { width: w, height: h } = ctx.canvas;
  const size = Math.min(w, h);
  ctx.fillStyle = '#050608';
  ctx.fillRect(0, 0, w, h);
  const n = data.vectorSize;
  const image = ctx.createImageData(n, n);
  let peak = 1;
  for (const count of data.vector) peak = Math.max(peak, count);
  const half = (n - 1) / 2;
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      const value = glow(data.vector[y * n + x], peak);
      if (value === 0) {
        continue;
      }
      // Tint each cell with the hue it stands for.
      const cb = (x - half) / (2 * half);
      const cr = (half - y) / (2 * half);
      const red = 0.6 + 1.5748 * cr;
      const blue = 0.6 + 1.8556 * cb;
      const green = 0.6 - 0.1873 * cb - 0.4681 * cr;
      const index = (y * n + x) * 4;
      image.data[index] = Math.max(60, Math.min(255, red * 255)) * value;
      image.data[index + 1] = Math.max(60, Math.min(255, green * 255)) * value;
      image.data[index + 2] = Math.max(60, Math.min(255, blue * 255)) * value;
      image.data[index + 3] = 255;
    }
  }
  const buffer = new OffscreenCanvas(n, n);
  buffer.getContext('2d')!.putImageData(image, 0, 0);
  const left = (w - size) / 2;
  const top = (h - size) / 2;
  ctx.drawImage(buffer, left, top, size, size);
  const cx = w / 2;
  const cy = h / 2;
  const radius = size / 2 - 1;
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.moveTo(cx - radius, cy);
  ctx.lineTo(cx + radius, cy);
  ctx.moveTo(cx, cy - radius);
  ctx.lineTo(cx, cy + radius);
  ctx.stroke();
  // Skin tone line (about 123° on a standard vectorscope: between red and yellow).
  ctx.strokeStyle = 'rgba(251,191,36,0.35)';
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  const skin = (-123 * Math.PI) / 180;
  ctx.lineTo(cx + Math.cos(skin) * radius, cy + Math.sin(skin) * radius);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.font = '9px ui-monospace, monospace';
  for (const [label, red, green, blue] of TARGETS) {
    const level = luma709(red, green, blue);
    const cb = (blue - level) / 1.8556 / 255;
    const cr = (red - level) / 1.5748 / 255;
    ctx.fillText(label, cx + cb * 2 * radius - 5, cy - cr * 2 * radius + 3);
  }
}

export function drawHistogram(ctx: CanvasRenderingContext2D, data: ScopeData) {
  const { width: w, height: h } = ctx.canvas;
  ctx.fillStyle = '#050608';
  ctx.fillRect(0, 0, w, h);
  const { r, g, b } = data.histogram;
  let peak = 1;
  for (let level = 2; level < 254; level += 1) peak = Math.max(peak, r[level], g[level], b[level]);
  ctx.globalCompositeOperation = 'lighter';
  for (const [channel, color] of [
    [r, 'rgba(248,113,113,0.75)'],
    [g, 'rgba(74,222,128,0.75)'],
    [b, 'rgba(96,165,250,0.75)'],
  ] as const) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let level = 0; level < 256; level += 1) {
      ctx.lineTo((level / 255) * w, h - Math.min(1, channel[level] / peak) * (h - 2));
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
}

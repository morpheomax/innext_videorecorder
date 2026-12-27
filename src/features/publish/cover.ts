/**
 * Cover image (thumbnail) for a video: a frame of the edit with an optional big title on top,
 * drawn in the browser. YouTube Shorts, TikTok and Reels let you pick or upload one.
 */

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('The frame could not be read.'));
    image.src = src;
  });
}

/** Lines of `text` that fit `maxWidth` with the context's font. */
export function wrapTitle(measure: (text: string) => number, text: string, maxWidth: number) {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let current = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = current ? `${current} ${word}` : word;
      if (current && measure(candidate) > maxWidth) {
        lines.push(current);
        current = word;
      } else {
        current = candidate;
      }
    }
    if (current) {
      lines.push(current);
    }
  }
  return lines;
}

/**
 * A JPEG cover: the frame, a soft shade where the title goes and the title in big bold type,
 * with its last line on a box of the accent color (the hook word).
 */
export async function renderCover(frame: string, options: { title?: string; accent?: string; position?: 'top' | 'middle' | 'bottom' } = {}): Promise<Blob> {
  const image = await loadImage(frame);
  // At least 1080 px wide (what the networks ask for): the frame is scaled up, the title drawn sharp.
  const scale = Math.max(1, 1080 / Math.min(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.naturalWidth * scale);
  canvas.height = Math.round(image.naturalHeight * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas is not available.');
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const title = options.title?.trim();
  if (title) {
    const width = canvas.width;
    const height = canvas.height;
    const portrait = height > width;
    const size = Math.round(Math.min(width, height) * (portrait ? 0.11 : 0.1));
    ctx.font = `900 ${size}px Inter, "Segoe UI", system-ui, sans-serif`;
    const lines = wrapTitle((text) => ctx.measureText(text.toUpperCase()).width, title, width * 0.86).slice(0, 4);
    const lineHeight = size * 1.12;
    const blockHeight = lines.length * lineHeight;
    const position = options.position ?? (portrait ? 'top' : 'middle');
    const centerY = position === 'top' ? height * (portrait ? 0.24 : 0.28) : position === 'bottom' ? height * 0.74 : height * 0.5;
    const top = centerY - blockHeight / 2;
    const shade = ctx.createLinearGradient(0, top - size * 1.5, 0, top + blockHeight + size * 1.5);
    shade.addColorStop(0, 'rgba(0,0,0,0)');
    shade.addColorStop(0.3, 'rgba(0,0,0,0.55)');
    shade.addColorStop(0.7, 'rgba(0,0,0,0.55)');
    shade.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, top - size * 1.5, width, blockHeight + size * 3);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    lines.forEach((line, index) => {
      const text = line.toUpperCase();
      const y = top + lineHeight * (index + 0.5);
      const last = index === lines.length - 1 && lines.length > 1;
      if (last) {
        const boxWidth = ctx.measureText(text).width + size * 0.6;
        ctx.fillStyle = options.accent ?? '#facc15';
        ctx.beginPath();
        ctx.roundRect(width / 2 - boxWidth / 2, y - size * 0.62, boxWidth, size * 1.24, size * 0.18);
        ctx.fill();
        ctx.fillStyle = '#111827';
        ctx.fillText(text, width / 2, y + size * 0.04);
        return;
      }
      ctx.lineWidth = size * 0.16;
      ctx.strokeStyle = '#000000';
      ctx.strokeText(text, width / 2, y);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(text, width / 2, y);
    });
  }
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The cover could not be made.'))), 'image/jpeg', 0.92));
}

/** A hex color mixed toward white (amount > 0) or black (amount < 0); other colors pass through. */
export function shade(hex: string, amount: number) {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) {
    return hex;
  }
  const value = parseInt(match[1], 16);
  const target = amount > 0 ? 255 : 0;
  const mix = (channel: number) => Math.round(channel + (target - channel) * Math.min(1, Math.abs(amount)));
  const r = mix((value >> 16) & 255);
  const g = mix((value >> 8) & 255);
  const b = mix(value & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/** The same color fully transparent (for gradients that fade out without a grey fringe). */
export function clear(hex: string) {
  return /^#[0-9a-f]{6}$/i.test(hex.trim()) ? `${hex.trim()}00` : 'rgba(0, 0, 0, 0)';
}

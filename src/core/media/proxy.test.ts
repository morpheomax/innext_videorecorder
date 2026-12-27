import { describe, expect, it } from 'vitest';
import { needsProxy, proxySize } from './proxy';

describe('preview proxies', () => {
  it('are made only for heavy videos', () => {
    expect(needsProxy({ width: 3840, height: 2160, fps: 30 })).toBe(true);
    expect(needsProxy({ width: 2560, height: 1440, fps: 24 })).toBe(true);
    expect(needsProxy({ width: 1920, height: 1080, fps: 60 })).toBe(true);
    expect(needsProxy({ width: 1080, height: 1920, fps: 60 })).toBe(true);
    expect(needsProxy({ width: 1920, height: 1080, fps: 30 })).toBe(false);
    expect(needsProxy({ width: 1280, height: 720, fps: 60 })).toBe(false);
    expect(needsProxy({ width: 0, height: 0, fps: 30 })).toBe(false);
  });

  it('keep the aspect ratio with even sizes', () => {
    expect(proxySize(3840, 2160)).toEqual({ width: 1280, height: 720 });
    expect(proxySize(2160, 3840)).toEqual({ width: 720, height: 1280 });
    expect(proxySize(1920, 1080)).toEqual({ width: 1280, height: 720 });
    const odd = proxySize(4096, 2160);
    expect(odd.width % 2).toBe(0);
    expect(odd.height).toBe(720);
    expect(Math.abs(odd.width / odd.height - 4096 / 2160)).toBeLessThan(0.005);
    expect(proxySize(640, 360)).toEqual({ width: 640, height: 360 });
  });
});

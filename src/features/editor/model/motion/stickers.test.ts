import { describe, expect, it } from 'vitest';
import { findNotoEmoji, notoEmojiList, notoLottieUrl } from './noto-emoji';
import { lottieAspect, stickerCredits, stickerElement } from './stickers';

const square = JSON.stringify({ v: '5.7', fr: 30, ip: 0, op: 60, w: 512, h: 512, layers: [] });
const wide = JSON.stringify({ v: '5.7', fr: 30, ip: 0, op: 60, w: 800, h: 400, layers: [] });

describe('animated stickers', () => {
  it('keep the animation proportions in any format', () => {
    expect(lottieAspect(wide)).toBe(2);
    expect(lottieAspect('nope')).toBe(1);
    const vertical = stickerElement({ id: 's', format: '9:16', data: square, size: 360 });
    // 360 px of a 720 x 1280 frame: half the width, 360/1280 of the height.
    expect(vertical.width).toBeCloseTo(0.5);
    expect(vertical.height).toBeCloseTo(360 / 1280);
    const banner = stickerElement({ id: 'b', format: '16:9', data: wide, size: 400 });
    expect((banner.width * 1280) / (banner.height * 720)).toBeCloseTo(2);
    expect(vertical).toMatchObject({ type: 'lottie', in: 'pop', out: 'fade' });
  });

  it('collect their credits once', () => {
    const credit = 'Noto, CC BY 4.0';
    const a = stickerElement({ id: 'a', format: '1:1', data: square, credit });
    const b = stickerElement({ id: 'b', format: '1:1', data: square, credit });
    expect(stickerCredits([a, b, stickerElement({ id: 'c', format: '1:1', data: square })])).toEqual([credit]);
  });

  it('find Noto emoji by character, codepoints or name', () => {
    expect(notoEmojiList().length).toBeGreaterThan(800);
    expect(findNotoEmoji('🔥')[0].code).toBe('1f525');
    expect(findNotoEmoji('❤️')[0].code).toBe('2764_fe0f');
    expect(findNotoEmoji('❤')[0].code).toBe('2764_fe0f');
    expect(findNotoEmoji('thumbs up')[0].code).toBe('1f44d');
    expect(findNotoEmoji('1f680')[0].name).toBe('rocket');
    expect(findNotoEmoji('').length).toBe(24);
    expect(notoLottieUrl('2764_fe0f')).toBe('https://fonts.gstatic.com/s/e/notoemoji/latest/2764_fe0f/lottie.json');
  });
});

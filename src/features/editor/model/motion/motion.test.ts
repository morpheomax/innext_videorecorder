import { describe, expect, it } from 'vitest';
import type { MotionElement } from '../../types';
import { activeWordIndex, counterText, elementStateAt, hasTextAnimation, progressFill, splitGraphemes, springOut, unitStateAt, unitTiming } from './motion';

const box = (patch: Partial<MotionElement> = {}): MotionElement => ({ id: 'e', type: 'rect', x: 0.5, y: 0.5, width: 0.2, height: 0.1, ...patch });

describe('kinetic text timing', () => {
  it('detects when a text is animated', () => {
    expect(hasTextAnimation(undefined)).toBe(false);
    expect(hasTextAnimation({ in: 'none', out: 'none' })).toBe(false);
    expect(hasTextAnimation({ highlight: 'box' })).toBe(true);
  });

  it('shrinks the stagger so in and out fit in the clip', () => {
    const timing = unitTiming({ in: 'fade', out: 'fade', stagger: 0.5, duration: 0.4 }, 10, 4);
    // Half the clip (2 s) for the entrance: 0.4 + 9 * stagger <= 2
    expect(0.4 + 9 * timing.stagger).toBeLessThanOrEqual(2 + 1e-9);
    expect(timing.duration).toBe(0.4);
  });

  it('brings units in one after the other', () => {
    const animation = { in: 'fade' as const, stagger: 0.1, duration: 0.2 };
    expect(unitStateAt(animation, 0, 3, 0, 5).alpha).toBe(0);
    expect(unitStateAt(animation, 0, 3, 0.2, 5).alpha).toBeCloseTo(1);
    // Unit 2 starts at 0.2 s.
    expect(unitStateAt(animation, 2, 3, 0.2, 5).alpha).toBe(0);
    expect(unitStateAt(animation, 2, 3, 0.4, 5).alpha).toBeCloseTo(1);
  });

  it('takes units out at the end of the clip', () => {
    const animation = { out: 'rise' as const, stagger: 0, duration: 0.5 };
    expect(unitStateAt(animation, 0, 1, 1, 4).alpha).toBe(1);
    const leaving = unitStateAt(animation, 0, 1, 3.75, 4);
    expect(leaving.alpha).toBeLessThan(1);
    expect(leaving.dy).toBeGreaterThan(0);
    expect(unitStateAt(animation, 0, 1, 4, 4).alpha).toBeCloseTo(0);
  });

  it('pops past full size before settling', () => {
    const animation = { in: 'pop' as const, duration: 1 };
    const scales = [0.5, 0.6, 0.7, 0.8].map((time) => unitStateAt(animation, 0, 1, time, 10).scale);
    expect(Math.max(...scales)).toBeGreaterThan(1);
    expect(unitStateAt(animation, 0, 1, 1, 10).scale).toBeCloseTo(1);
  });

  it('shows typewriter letters all at once when their turn comes', () => {
    const animation = { in: 'typewriter' as const, stagger: 0.1, duration: 0.05 };
    expect(unitStateAt(animation, 3, 10, 0.29, 5).alpha).toBe(0);
    expect(unitStateAt(animation, 3, 10, 0.31, 5).alpha).toBe(1);
  });

  it('spreads karaoke words by their length', () => {
    const words = ['a', 'bbbbbbb', 'c'];
    expect(activeWordIndex(words, -1, 3)).toBe(-1);
    expect(activeWordIndex(words, 0, 3)).toBe(0);
    expect(activeWordIndex(words, 1.5, 3)).toBe(1);
    expect(activeWordIndex(words, 2.9, 3)).toBe(2);
    expect(activeWordIndex(words, 99, 3)).toBe(2);
  });

  it('keeps emoji and accents whole', () => {
    expect(splitGraphemes('Año 👍🏽')).toEqual(['A', 'ñ', 'o', ' ', '👍🏽']);
  });
});

describe('motion elements', () => {
  it('is only visible inside its window', () => {
    const element = box({ start: 1, end: 2 });
    expect(elementStateAt(element, 0.5, 5).visible).toBe(false);
    expect(elementStateAt(element, 1.5, 5).visible).toBe(true);
    expect(elementStateAt(element, 2, 5).visible).toBe(false);
  });

  it('defaults to the whole clip', () => {
    expect(elementStateAt(box(), 4.99, 5).visible).toBe(true);
    expect(elementStateAt(box(), 4.99, 5).length).toBe(5);
  });

  it('wipes in from the left', () => {
    const state = elementStateAt(box({ in: 'wipe-right', animDuration: 1 }), 0.5, 5);
    expect(state.reveal?.x0).toBe(0);
    expect(state.reveal?.x1).toBeGreaterThan(0);
    expect(state.reveal?.x1).toBeLessThan(1);
    expect(elementStateAt(box({ in: 'wipe-right', animDuration: 1 }), 1.5, 5).reveal?.x1).toBeCloseTo(1);
  });

  it('slides in and fades out', () => {
    const element = box({ in: 'slide-left', out: 'fade', animDuration: 0.5 });
    expect(elementStateAt(element, 0, 4).dx).toBeLessThan(0);
    expect(elementStateAt(element, 2, 4).dx).toBe(0);
    expect(elementStateAt(element, 3.9, 4).alpha).toBeLessThan(0.5);
  });

  it('counts up and formats numbers the Chilean way', () => {
    const counter = box({ type: 'counter', from: 0, to: 12500, prefix: '$', countDuration: 2 });
    expect(counterText(counter, 0)).toBe('$0');
    expect(counterText(counter, 5)).toBe('$12.500');
    expect(counterText({ ...counter, to: 3.5, decimals: 1, prefix: '', suffix: '%' }, 5)).toBe('3,5%');
  });

  it('fills a progress bar over its life', () => {
    const bar = box({ type: 'progress' });
    expect(progressFill(bar, 0, 10)).toBe(0);
    expect(progressFill(bar, 5, 10)).toBe(0.5);
    expect(progressFill(bar, 20, 10)).toBe(1);
  });
});

describe('spring entrance', () => {
  it('starts hidden and small, overshoots, and lands exactly at full size', () => {
    expect(springOut(0)).toBe(0);
    expect(springOut(1)).toBe(1);
    expect(Math.max(...Array.from({ length: 50 }, (_, i) => springOut(i / 50)))).toBeGreaterThan(1);
    const element = { id: 'a', type: 'rect', x: 0.5, y: 0.5, width: 0.2, height: 0.2, in: 'spring', animDuration: 0.5 } as const;
    expect(elementStateAt(element, 0, 5).alpha).toBe(0);
    expect(elementStateAt(element, 1, 5).scale).toBeCloseTo(1);
  });
});

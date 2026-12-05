import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * App-wide tooltips. Any element with a `title` shows a styled tooltip shortly after the pointer
 * rests on it (or when it gets keyboard focus), instead of the slow native one. While shown,
 * the title moves to `data-tip-held` so the browser does not draw its own tooltip on top; it is
 * put back when the pointer leaves. Icon-only controls keep their accessible name meanwhile.
 * Elements that cannot carry a title (SVG shapes) can use `data-tip` instead.
 */
const SHOW_DELAY_MS = 350;
const GAP = 8;

interface TipState {
  text: string;
  rect: DOMRect;
}

function findTitled(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) {
    return null;
  }
  // Matches the title attribute only (SVG <title> children are separate elements).
  return target.closest<HTMLElement>('[title], [data-tip], [data-tip-held]');
}

export function TooltipLayer() {
  const [tip, setTip] = useState<TipState | null>(null);
  const activeRef = useRef<HTMLElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState<{ left: number; top: number; below: boolean } | null>(null);

  useEffect(() => {
    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const release = () => {
      clearTimer();
      const element = activeRef.current;
      activeRef.current = null;
      setTip(null);
      if (!element) {
        return;
      }
      const stored = element.getAttribute('data-tip-held');
      element.removeAttribute('data-tip-held');
      if (element.getAttribute('data-tip-label') === 'auto') {
        element.removeAttribute('aria-label');
        element.removeAttribute('data-tip-label');
      }
      // React may have written a new title while it was shown: keep that one.
      if (stored !== null && !element.hasAttribute('title')) {
        element.setAttribute('title', stored);
      }
    };

    const capture = (element: HTMLElement) => {
      if (activeRef.current === element) {
        return;
      }
      release();
      const text = element.getAttribute('title') ?? element.getAttribute('data-tip-held') ?? element.getAttribute('data-tip') ?? '';
      if (!text.trim()) {
        return;
      }
      activeRef.current = element;
      if (element.hasAttribute('title')) {
        element.setAttribute('data-tip-held', text);
        element.removeAttribute('title');
        // The title was the accessible name of an icon-only control: keep it while hidden.
        const labelled = 'labels' in element && Boolean((element as HTMLInputElement).labels?.length);
        if (!labelled && !element.hasAttribute('aria-label') && !element.hasAttribute('aria-labelledby') && !element.textContent?.trim()) {
          element.setAttribute('aria-label', text);
          element.setAttribute('data-tip-label', 'auto');
        }
      }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        if (activeRef.current === element && element.isConnected) {
          setTip({ text, rect: element.getBoundingClientRect() });
        }
      }, SHOW_DELAY_MS);
    };

    const onPointerOver = (event: PointerEvent) => {
      if (event.pointerType === 'touch') {
        return;
      }
      const element = findTitled(event.target);
      if (element) {
        capture(element);
      } else if (activeRef.current) {
        release();
      }
    };

    const onPointerOut = (event: PointerEvent) => {
      const element = activeRef.current;
      if (element && !(event.relatedTarget instanceof Node && element.contains(event.relatedTarget))) {
        release();
      }
    };

    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && target.matches(':focus-visible')) {
        const element = findTitled(target);
        if (element === target) {
          capture(element);
        }
      }
    };

    // Any press, scroll or key hides the tooltip so it never covers what the user works on.
    const hide = () => {
      if (activeRef.current) {
        release();
      }
    };

    document.addEventListener('pointerover', onPointerOver, true);
    document.addEventListener('pointerout', onPointerOut, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', hide, true);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('wheel', hide, { capture: true, passive: true });
    document.addEventListener('keydown', hide, true);
    window.addEventListener('blur', hide);
    return () => {
      release();
      document.removeEventListener('pointerover', onPointerOver, true);
      document.removeEventListener('pointerout', onPointerOut, true);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', hide, true);
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('wheel', hide, true);
      document.removeEventListener('keydown', hide, true);
      window.removeEventListener('blur', hide);
    };
  }, []);

  // Measure the bubble, then place it above the control (below when there is no room).
  useEffect(() => {
    if (!tip || !bubbleRef.current) {
      setPosition(null);
      return;
    }
    const bubble = bubbleRef.current.getBoundingClientRect();
    const below = tip.rect.top - bubble.height - GAP < 4;
    const top = below ? tip.rect.bottom + GAP : tip.rect.top - bubble.height - GAP;
    const centered = tip.rect.left + tip.rect.width / 2 - bubble.width / 2;
    const left = Math.min(Math.max(6, centered), window.innerWidth - bubble.width - 6);
    setPosition({ left, top, below });
  }, [tip]);

  if (!tip) {
    return null;
  }

  return createPortal(
    <div
      ref={bubbleRef}
      role="tooltip"
      data-testid="app-tooltip"
      className="pointer-events-none fixed z-[200] max-w-[280px] rounded-md border border-white/10 bg-[#1c2027] px-2.5 py-1.5 text-[12px] leading-snug text-zinc-100 shadow-xl transition-opacity duration-100"
      style={{ left: position?.left ?? 0, top: position?.top ?? 0, opacity: position ? 1 : 0 }}
    >
      {tip.text}
    </div>,
    document.body,
  );
}

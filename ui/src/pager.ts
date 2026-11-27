import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

/** Movement before a gesture counts as swipe or vertical scroll. */
const LOCK_PX = 8;
/** A swipe changes the page after this share of the width ... */
const DISTANCE_SHARE = 0.1;
const MAX_DISTANCE_PX = 60;
/** ... or when the finger is this fast (px/ms) at release. */
const FLICK_SPEED = 0.25;
const VELOCITY_WINDOW_MS = 100;
/** Resistance when pulling past the first/last page. */
const EDGE_RESISTANCE = 0.3;
/** Elements that handle horizontal drags themselves. */
const IGNORE = 'input, textarea, select, .wiggle, .grab-range';

interface Gesture {
  id: number;
  x0: number;
  y0: number;
  base: number;
  dx: number;
  axis: 'x' | 'y' | null;
  samples: [number, number][];
}

interface Options {
  count: number;
  index: number;
  onIndex: (i: number) => void;
  /** Fractional page position, for the page indicator. */
  onProgress: (pos: number) => void;
}

/**
 * Horizontal paging driven by pointer events instead of native scroll snapping:
 * short swipes are enough, and a new swipe continues from wherever the running
 * animation is, so several quick swipes skip several pages.
 */
export function usePager({ count, index, onIndex, onProgress }: Options) {
  const trackRef = useRef<HTMLDivElement>(null);
  const indexRef = useRef(index);
  indexRef.current = index;
  const progressRef = useRef(onProgress);
  progressRef.current = onProgress;
  const gesture = useRef<Gesture | null>(null);
  const lastSwipe = useRef(0);
  const frame = useRef(0);
  const placed = useRef(false);

  const width = () => trackRef.current?.clientWidth || 1;

  const current = () => {
    const el = trackRef.current;
    return el ? new DOMMatrixReadOnly(getComputedStyle(el).transform).m41 : 0;
  };

  const place = useCallback((px: number, animate: boolean) => {
    const el = trackRef.current;
    if (!el) return;
    cancelAnimationFrame(frame.current);
    el.style.transition = animate ? '' : 'none';
    el.style.transform = `translate3d(${px}px, 0, 0)`;
    if (!animate) {
      progressRef.current(-px / width());
      return;
    }
    // Let the indicator follow the CSS transition frame by frame.
    const end = performance.now() + 600;
    const follow = () => {
      const now = current();
      progressRef.current(-now / width());
      if (Math.abs(now - px) > 0.5 && performance.now() < end) frame.current = requestAnimationFrame(follow);
    };
    frame.current = requestAnimationFrame(follow);
  }, []);

  // Follow index changes from outside (dots, new page, restored page). The first
  // placement happens without animation.
  useLayoutEffect(() => {
    if (gesture.current) return;
    place(-index * width(), placed.current);
    placed.current = true;
  }, [index, count, place]);

  useEffect(() => {
    const onResize = () => place(-indexRef.current * width(), false);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [place]);

  const settle = () => place(-indexRef.current * width(), true);

  function finish(e: React.PointerEvent, completed: boolean) {
    const g = gesture.current;
    if (!g || e.pointerId !== g.id) return;
    gesture.current = null;
    if (g.axis !== 'x') {
      settle();
      return;
    }
    const w = width();
    const pos = -current() / w;
    const now = performance.now();
    const first = g.samples.find(([t]) => now - t <= VELOCITY_WINDOW_MS) ?? g.samples[g.samples.length - 1];
    const last = g.samples[g.samples.length - 1];
    const speed = (last[1] - first[1]) / Math.max(1, last[0] - first[0]);
    const far = Math.abs(g.dx) > Math.min(MAX_DISTANCE_PX, w * DISTANCE_SHARE);
    const flick = Math.abs(speed) > FLICK_SPEED && Math.sign(speed) === Math.sign(g.dx);
    let target = Math.round(pos);
    if (completed && (far || flick)) {
      // Relative to the latest target, so quick repeated swipes keep advancing.
      target = g.dx < 0 ? Math.max(indexRef.current, Math.floor(pos)) + 1 : Math.min(indexRef.current, Math.ceil(pos)) - 1;
    }
    target = Math.min(count - 1, Math.max(0, target));
    lastSwipe.current = Date.now();
    indexRef.current = target;
    onIndex(target);
    place(-target * w, true);
  }

  const handlers = {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button > 0 || (e.target as Element).closest(IGNORE)) return;
      const px = current();
      place(px, false);
      gesture.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, base: px, dx: 0, axis: null, samples: [[performance.now(), e.clientX]] };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const g = gesture.current;
      if (!g || e.pointerId !== g.id) return;
      const dx = e.clientX - g.x0;
      const dy = e.clientY - g.y0;
      if (!g.axis) {
        if (Math.hypot(dx, dy) < LOCK_PX) return;
        g.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
        if (g.axis === 'y') {
          gesture.current = null;
          settle();
          return;
        }
      }
      g.dx = dx;
      g.samples.push([performance.now(), e.clientX]);
      if (g.samples.length > 8) g.samples.shift();
      const min = -(count - 1) * width();
      let px = g.base + dx;
      if (px > 0) px *= EDGE_RESISTANCE;
      if (px < min) px = min + (px - min) * EDGE_RESISTANCE;
      place(px, false);
    },
    onPointerUp: (e: React.PointerEvent) => finish(e, true),
    onPointerCancel: (e: React.PointerEvent) => finish(e, false),
    // A swipe that ended on a tile must not also press it.
    onClickCapture: (e: React.MouseEvent) => {
      if (Date.now() - lastSwipe.current < 350) {
        e.stopPropagation();
        e.preventDefault();
      }
    },
  };

  return { trackRef, handlers };
}

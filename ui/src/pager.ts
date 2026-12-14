import { useEffect, useLayoutEffect, useRef } from 'react';

/** Movement before a gesture counts as swipe or vertical scroll. */
const LOCK_PX = 8;
/** A release still moving towards the next page turns it, however short the swipe was, like
    on iOS (user's wish; 0.45 px/ms and 25 px after the lock let small swipes spring back).
    Only a finger that came (almost) to rest decides by distance below; it must also have
    moved FLICK_MIN_PX in the last VELOCITY_WINDOW_MS, so a jitter while lifting is no flick. */
const FLICK_SPEED = 0.05;
const FLICK_MIN_PX = 3;
/** ... otherwise the page where the movement would coast to wins: iOS' fast deceleration
    rate per ms, the one paging scroll views use. A slow release needs more than half a page. */
const DECELERATION = 0.99;
const VELOCITY_WINDOW_MS = 80;
/** Share of a page around each page that counts as on it when a swipe catches the page. */
const CATCH_SNAP = 0.05;
const MAX_SPEED = 4;
/** Critically damped spring that settles the page, by its response time (ms): it slows down
    onto the page without swinging past it, like iOS, and is still after ~0.45 s. A bounce
    past the page (user's earlier wish) swung back right before a second quick swipe went on;
    a slower, softer spring kept creeping for a second, which looked like the page got stuck. */
const SPRING_RESPONSE_MS = 360;
/** Start speed as a share of the way left per ms, so every page change looks about the same,
    flick or slow (user's wish). A faster finger towards the page adds up to HANDOFF_SPEED,
    a finger moving away hands over up to AWAY_SPEED, so the page never jerks around at the
    moment the finger lets go. */
const START_SPEED = 0.003;
const HANDOFF_SPEED = 2;
const AWAY_SPEED = 0.4;
const OMEGA = (2 * Math.PI) / SPRING_RESPONSE_MS;
const MAX_SETTLE_MS = 1200;
/** Most a settle over several pages is slowed down (dots far apart would take too long). */
const MAX_STRETCH = 2;
/** Keyframe spacing: 120 per second, so 120 Hz screens (ProMotion) get no visible steps. */
const FRAME_MS = 1000 / 120;
/** Rubber band past the first/last page (UIScrollView's constant). */
const RUBBER = 0.55;
/** Elements that handle horizontal drags themselves. */
const IGNORE = 'input, textarea, select, .grab-range';

interface Gesture {
  id: number;
  x0: number;
  y0: number;
  base: number;
  dx: number;
  axis: 'x' | 'y' | null;
  samples: [number, number][];
}

/** Offset from the target (px) and speed (px/ms) after `t` ms of a settle. */
type Motion = (t: number) => { x: number; v: number };

interface Settle {
  animation: Animation;
  target: number;
  at: Motion;
  duration: number;
}

interface Options {
  count: number;
  index: number;
  onIndex: (i: number) => void;
  /** Fractional page position, for the page indicator. */
  onProgress: (pos: number) => void;
}

/** Offset from the target (px) and speed (px/ms) of the spring after `t` ms. */
function spring(x0: number, v0: number, t: number) {
  const c = v0 + OMEGA * x0;
  const e = Math.exp(-OMEGA * t);
  const x = (x0 + c * t) * e;
  return { x, v: c * e - OMEGA * x };
}

function settleTime(x0: number, v0: number) {
  let t = 0;
  for (; t < MAX_SETTLE_MS; t += FRAME_MS) {
    const s = spring(x0, v0, t);
    if (Math.abs(s.x) < 0.3 && Math.abs(s.v) < 0.02) break;
  }
  return Math.max(FRAME_MS, t);
}

/**
 * The settle from offset `x0` with speed `v0` to the page: the spring, slowed down in time by
 * how many pages it has to go (up to MAX_STRETCH), so a second swipe that caught the page on
 * its way, or a dot farther away, moves exactly like a single swipe, only longer. The spring
 * alone gets faster the farther it has to go, which flashed the page in between past in a
 * few big steps; an even glide before the last page instead sped up again for the landing.
 */
function motion(x0: number, v0: number, page: number): { at: Motion; duration: number } {
  const k = Math.max(1, Math.min(MAX_STRETCH, Math.abs(x0) / page));
  // Faster than OMEGA * x0 towards the page, even a critically damped spring swings past it.
  const towards = -Math.sign(x0) * v0 * k;
  const v = towards > OMEGA * Math.abs(x0) ? -Math.sign(x0) * OMEGA * Math.abs(x0) : v0 * k;
  return {
    at: (t) => {
      const s = spring(x0, v, t / k);
      return { x: s.x, v: s.v / k };
    },
    duration: settleTime(x0, v) * k,
  };
}

const translate = (px: number) => `translate3d(${px}px, 0, 0)`;

/**
 * Horizontal paging driven by pointer events instead of native scroll snapping. The page
 * follows the finger 1:1 and settles with a spring, the same for every page change. The
 * settle runs as a Web Animation (transform only), so the browser can run it off the main
 * thread and React work can't make it stutter; the new index is reported when it has
 * settled for the same reason. A new swipe catches the page wherever it is, so several
 * quick swipes skip several pages.
 */
export function usePager({ count, index, onIndex, onProgress }: Options) {
  const trackRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef(onProgress);
  progressRef.current = onProgress;
  const onIndexRef = useRef(onIndex);
  onIndexRef.current = onIndex;
  const countRef = useRef(count);
  countRef.current = count;
  /** Page the pager is at or heading to; the `index` prop follows it once settled. */
  const target = useRef(index);
  const propIndex = useRef<number | null>(null);
  /** Track position (px) while no settle animation runs. */
  const pos = useRef(0);
  const widthRef = useRef(1);
  const settle = useRef<Settle | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const lastSwipe = useRef(0);
  const frame = useRef(0);

  const measure = () => {
    widthRef.current = trackRef.current?.clientWidth || 1;
    return widthRef.current;
  };

  const report = (px: number) => progressRef.current(-px / widthRef.current);

  const setPx = (px: number) => {
    pos.current = px;
    const el = trackRef.current;
    if (el) el.style.transform = translate(px);
    report(px);
  };

  /** Time into a settle now. The animation's own currentTime is the start of the current
      frame, while the screen (120 Hz, off the main thread) may already show a later one. */
  const elapsed = (s: Settle) => {
    const start = s.animation.startTime;
    return start === null ? 0 : performance.now() - Number(start);
  };

  const settlePx = (s: Settle) => {
    const t = elapsed(s);
    return t >= s.duration ? s.target : s.target + s.at(t).x;
  };

  /** Stops a running settle where it is now. */
  const stop = () => {
    const s = settle.current;
    cancelAnimationFrame(frame.current);
    if (!s) return;
    settle.current = null;
    const px = settlePx(s);
    s.animation.cancel();
    setPx(px);
  };

  const commit = () => {
    if (propIndex.current !== target.current) onIndexRef.current(target.current);
  };

  /** `finger`: the finger's speed (px/ms) when it let go, 0 when no finger moved the page. */
  const animateTo = (page: number, finger = 0) => {
    stop();
    const el = trackRef.current;
    const w = widthRef.current;
    const to = -page * w;
    const x0 = pos.current - to;
    // A single page's start speed also when the target is farther: motion() slows such a
    // settle down in time, so it starts like a single swipe.
    const own = -START_SPEED * Math.max(-w, Math.min(w, x0));
    const v0 =
      finger * own > 0
        ? Math.sign(own) * Math.max(Math.abs(own), Math.min(Math.abs(finger), HANDOFF_SPEED))
        : Math.max(-AWAY_SPEED, Math.min(AWAY_SPEED, finger)) || own;
    if (!el || Math.abs(x0) < 0.5) {
      setPx(to);
      commit();
      return;
    }
    const { at, duration } = motion(x0, v0, w);
    const frames: Keyframe[] = [];
    for (let t = 0; t < duration; t += FRAME_MS) {
      frames.push({ transform: translate(to + at(t).x), offset: t / duration });
    }
    frames.push({ transform: translate(to), offset: 1 });
    // The end state stays as inline style once the animation is gone.
    el.style.transform = translate(to);
    pos.current = to;
    const animation = el.animate(frames, { duration, easing: 'linear' });
    const s: Settle = { animation, target: to, at, duration };
    settle.current = s;
    const follow = () => {
      if (settle.current !== s) return;
      report(settlePx(s));
      frame.current = requestAnimationFrame(follow);
    };
    frame.current = requestAnimationFrame(follow);
    animation.onfinish = () => {
      if (settle.current !== s) return;
      settle.current = null;
      cancelAnimationFrame(frame.current);
      report(to);
      commit();
    };
  };

  // Follow index changes from outside (dots, new page, restored page). The first
  // placement happens without animation.
  useLayoutEffect(() => {
    // The track appears only once the layout has loaded.
    if (!trackRef.current) return;
    const first = propIndex.current === null;
    const changed = propIndex.current !== index;
    propIndex.current = index;
    measure();
    if (first) {
      target.current = index;
      setPx(-index * widthRef.current);
      return;
    }
    if (gesture.current) return;
    if (changed && index !== target.current) {
      target.current = index;
      animateTo(index);
    } else if (!settle.current) {
      target.current = Math.max(0, Math.min(count - 1, target.current));
      animateTo(target.current);
    }
  }, [index, count]);

  useEffect(() => {
    const onResize = () => {
      stop();
      setPx(-target.current * measure());
      commit();
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      cancelAnimationFrame(frame.current);
    };
  }, []);

  const rubber = (over: number) => {
    const w = widthRef.current;
    return (1 - 1 / ((Math.abs(over) * RUBBER) / w + 1)) * w * Math.sign(over);
  };

  function finish(e: React.PointerEvent, completed: boolean) {
    const g = gesture.current;
    if (!g || e.pointerId !== g.id) return;
    gesture.current = null;
    // A tap or vertical move leaves a running settle alone.
    if (g.axis !== 'x') return;
    trackRef.current?.parentElement?.classList.remove('swiping');
    lastSwipe.current = Date.now();
    const w = widthRef.current;
    const page = -pos.current / w;
    const now = performance.now();
    const first = g.samples.find(([t]) => now - t <= VELOCITY_WINDOW_MS) ?? g.samples[g.samples.length - 1];
    const last = g.samples[g.samples.length - 1];
    const speed = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, (last[1] - first[1]) / Math.max(1, last[0] - first[0])));
    const lastPage = countRef.current - 1;
    // A swipe goes one page on in its direction, like iOS: from the page the caught page was
    // heading to when that lies ahead in the swipe direction (two quick swipes the same way
    // turn two pages), otherwise from where it was caught (between two pages, the one in the
    // swipe direction; counting from the nearest page instead sent a page caught at 0.76 on
    // its way back to 0 on to page 2 with a left swipe). Within CATCH_SNAP of a page counts
    // as on it, so a page still bouncing there isn't "between".
    const from = -g.base / w;
    const heading = target.current;
    const lo = (heading <= from + CATCH_SNAP ? heading : Math.ceil(from - CATCH_SNAP)) - 1;
    const hi = (heading >= from - CATCH_SNAP ? heading : Math.floor(from + CATCH_SNAP)) + 1;
    let next: number;
    if (!completed) {
      next = Math.round(page);
    } else if (Math.abs(speed) > FLICK_SPEED && Math.abs(g.dx) > FLICK_MIN_PX && Math.abs(last[1] - first[1]) >= FLICK_MIN_PX && Math.sign(speed) === Math.sign(g.dx)) {
      next = g.dx < 0 ? hi : lo;
    } else {
      const coast = (speed * DECELERATION) / (1 - DECELERATION);
      next = Math.round(-(pos.current + coast) / w);
    }
    next = Math.max(0, lo, Math.min(lastPage, hi, next));
    target.current = next;
    animateTo(next, completed ? speed : 0);
  }

  const handlers = {
    onPointerDown: (e: React.PointerEvent) => {
      // A second finger doesn't take over the swipe. The same pointer id again means its
      // release got lost (mouse let go outside), so that one starts over.
      if (gesture.current && gesture.current.id !== e.pointerId) return;
      if (e.button > 0 || (e.target as Element).closest(IGNORE)) return;
      // A tap on a moving page doesn't press a tile. It doesn't stop the page either: only a
      // horizontal drag takes it over (stopping and restarting on every tap made it judder).
      if (settle.current) lastSwipe.current = Date.now();
      measure();
      gesture.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, base: pos.current, dx: 0, axis: null, samples: [[performance.now(), e.clientX]] };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const g = gesture.current;
      if (!g || e.pointerId !== g.id) return;
      if (!g.axis) {
        const mx = e.clientX - g.x0;
        const my = e.clientY - g.y0;
        if (Math.hypot(mx, my) < LOCK_PX) return;
        g.axis = Math.abs(mx) > Math.abs(my) ? 'x' : 'y';
        if (g.axis === 'y') {
          gesture.current = null;
          return;
        }
        // Catch the page where it is now and follow the finger from here, without a jump.
        stop();
        trackRef.current?.parentElement?.classList.add('swiping');
        g.base = pos.current;
        g.x0 = e.clientX;
        g.samples = [[performance.now(), e.clientX]];
      }
      const dx = e.clientX - g.x0;
      g.dx = dx;
      g.samples.push([performance.now(), e.clientX]);
      if (g.samples.length > 10) g.samples.shift();
      const min = -(countRef.current - 1) * widthRef.current;
      let px = g.base + dx;
      if (px > 0) px = rubber(px);
      else if (px < min) px = min + rubber(px - min);
      setPx(px);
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

import { useEffect, useRef, useState } from 'react';
import { haptic } from './haptic';

/** Volume tile: how long a finger must rest before the slider takes over (swipes pass through). */
export const VOLUME_HOLD_MS = 160;
const MOVE_TOLERANCE_PX = 8;

interface Options {
  value: number;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
  /** Rest time before a touch grabs; 0 = grab on touch down. */
  holdMs?: number;
  onChange: (v: number) => void;
}

/**
 * Slider behaviour shared by the volume tile and the editor sliders: touch anywhere on
 * the track and the value jumps there and follows the finger. With `holdMs` the finger
 * must rest first; moving away before that is treated as a page swipe and ignored.
 * A mouse always grabs immediately.
 */
export function useGrabSlider({ value, min, max, step = 1, disabled, holdMs = 0, onChange }: Options) {
  const ref = useRef<HTMLDivElement>(null);
  const [grabbed, setGrabbed] = useState(false);
  const grabbedRef = useRef(false);
  const start = useRef<{ x: number; y: number; timer: number } | null>(null);
  const last = useRef({ x: 0 });
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // Once grabbed, the browser must not start scrolling. Only a non-passive native
  // touchmove listener can prevent that while keeping swipes possible before the grab.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const block = (e: TouchEvent) => {
      if (grabbedRef.current && e.cancelable) e.preventDefault();
    };
    el.addEventListener('touchmove', block, { passive: false });
    return () => el.removeEventListener('touchmove', block);
  }, []);

  function setFrom(x: number) {
    const r = ref.current?.getBoundingClientRect();
    if (!r || r.width === 0) return;
    const ratio = Math.min(1, Math.max(0, (x - r.left) / r.width));
    const raw = min + ratio * (max - min);
    const v = Math.round(raw / step) * step;
    onChangeRef.current(Number(v.toFixed(4)));
  }

  function grab(pointerId: number) {
    grabbedRef.current = true;
    setGrabbed(true);
    try {
      ref.current?.setPointerCapture(pointerId);
    } catch {
      /* pointer already gone */
    }
    if (holdMs > 0) haptic(8);
    setFrom(last.current.x);
  }

  function release() {
    if (start.current) window.clearTimeout(start.current.timer);
    start.current = null;
    grabbedRef.current = false;
    setGrabbed(false);
  }

  const handlers = disabled
    ? {}
    : {
        onPointerDown: (e: React.PointerEvent) => {
          if (e.button > 0) return;
          last.current.x = e.clientX;
          if (e.pointerType === 'mouse' || holdMs === 0) {
            grab(e.pointerId);
            return;
          }
          const id = e.pointerId;
          start.current = { x: e.clientX, y: e.clientY, timer: window.setTimeout(() => grab(id), holdMs) };
        },
        onPointerMove: (e: React.PointerEvent) => {
          last.current.x = e.clientX;
          if (grabbedRef.current) {
            // A grabbed slider owns the gesture; the page pager must not swipe.
            e.stopPropagation();
            setFrom(e.clientX);
          } else if (start.current && Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > MOVE_TOLERANCE_PX) {
            release();
          }
        },
        onPointerUp: release,
        onPointerCancel: release,
        onKeyDown: (e: React.KeyboardEvent) => {
          const delta = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? step : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -step : 0;
          if (delta) onChangeRef.current(Math.min(max, Math.max(min, Number((value + delta).toFixed(4)))));
        },
      };

  return { ref, grabbed, handlers };
}

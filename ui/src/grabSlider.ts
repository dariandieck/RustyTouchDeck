import { useEffect, useRef, useState } from 'react';
import { haptic } from './haptic';

/** Volume tile: how long a finger must rest before the slider takes over (swipes pass through). */
export const VOLUME_HOLD_MS = 160;
const MOVE_TOLERANCE_PX = 8;
/** Thumb sliders: touch must land within this distance of the thumb centre (44 px target). */
const THUMB_HIT_PX = 22;

interface Options {
  value: number;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
  /**
   * 'thumb': only a touch near the thumb grabs, immediately.
   * 'hold': a touch anywhere grabs after resting `holdMs`; moving earlier is a page swipe.
   */
  mode?: 'thumb' | 'hold';
  holdMs?: number;
  /** Runs from bottom to top ('hold' mode only). */
  vertical?: boolean;
  onChange: (v: number) => void;
}

/**
 * Slider behaviour shared by the volume tile and the editor sliders. The value never
 * jumps to the finger: once grabbed, movement along the track changes it relatively
 * (full track length = full range). A mouse in 'hold' mode grabs immediately.
 */
export function useGrabSlider({ value, min, max, step = 1, disabled, mode = 'thumb', holdMs = VOLUME_HOLD_MS, vertical = false, onChange }: Options) {
  const ref = useRef<HTMLDivElement>(null);
  const [grabbed, setGrabbed] = useState(false);
  const grabbedRef = useRef(false);
  const start = useRef<{ x: number; y: number; timer: number } | null>(null);
  const last = useRef(0);
  // Unrounded value while dragging, so small moves add up and clamping re-anchors.
  const exact = useRef(value);
  const valueRef = useRef(value);
  valueRef.current = value;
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

  /** Position along the track, growing with the value. */
  const along = (e: React.PointerEvent) => (vertical ? -e.clientY : e.clientX);

  function moveTo(pos: number) {
    const rect = ref.current?.getBoundingClientRect();
    const length = vertical ? rect?.height : rect?.width;
    if (!length) return;
    exact.current = Math.min(max, Math.max(min, exact.current + ((pos - last.current) / length) * (max - min)));
    last.current = pos;
    const v = Number((Math.round(exact.current / step) * step).toFixed(4));
    if (v !== valueRef.current) onChangeRef.current(v);
  }

  function grab(pointerId: number) {
    grabbedRef.current = true;
    setGrabbed(true);
    exact.current = valueRef.current;
    try {
      ref.current?.setPointerCapture(pointerId);
    } catch {
      /* pointer already gone */
    }
    if (mode === 'hold') haptic(8);
  }

  function nearThumb(x: number) {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return false;
    const ratio = (valueRef.current - min) / (max - min);
    return Math.abs(x - (r.left + ratio * r.width)) <= THUMB_HIT_PX;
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
          last.current = along(e);
          if (mode === 'thumb') {
            if (nearThumb(e.clientX)) grab(e.pointerId);
            return;
          }
          if (e.pointerType === 'mouse') {
            grab(e.pointerId);
            return;
          }
          const id = e.pointerId;
          start.current = { x: e.clientX, y: e.clientY, timer: window.setTimeout(() => grab(id), holdMs) };
        },
        onPointerMove: (e: React.PointerEvent) => {
          if (grabbedRef.current) {
            // A grabbed slider owns the gesture; the page pager must not swipe.
            e.stopPropagation();
            moveTo(along(e));
            return;
          }
          last.current = along(e);
          if (start.current && Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > MOVE_TOLERANCE_PX) release();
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

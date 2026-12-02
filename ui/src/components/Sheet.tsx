import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { CloseIcon } from './Icons';

let openSheets = 0;

/** Pulling the header down closes the sheet after this share of its height ... */
const CLOSE_SHARE = 0.3;
/** ... or when flicked faster than this (px/ms). */
const CLOSE_SPEED = 0.5;
const SPEED_WINDOW_MS = 100;
const SLIDE_MS = 200;

interface Props {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** Keep the height it opened with; content that expands later scrolls inside. */
  fixedHeight?: boolean;
}

/**
 * Modal panel that slides in from the bottom. The page behind it can't scroll while open.
 * Dragging the header down (far enough or with a flick) closes it like the X button.
 */
export function Sheet({ title, onClose, children, footer, fixedHeight }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (fixedHeight && ref.current) ref.current.style.height = `${ref.current.offsetHeight}px`;
  }, [fixedHeight]);

  const drag = useRef<{ id: number; y0: number; samples: [number, number][] } | null>(null);

  function moveSheet(dy: number, animate: boolean) {
    const el = ref.current;
    if (!el) return;
    el.style.transition = animate ? `transform ${SLIDE_MS}ms ease-out` : 'none';
    el.style.transform = dy ? `translateY(${dy}px)` : '';
  }

  const headHandlers = {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button > 0 || (e.target as Element).closest('button')) return;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* pointer already gone */
      }
      drag.current = { id: e.pointerId, y0: e.clientY, samples: [[performance.now(), e.clientY]] };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      d.samples.push([performance.now(), e.clientY]);
      if (d.samples.length > 8) d.samples.shift();
      moveSheet(Math.max(0, e.clientY - d.y0), false);
    },
    onPointerUp: (e: React.PointerEvent) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      drag.current = null;
      const dy = Math.max(0, e.clientY - d.y0);
      const now = performance.now();
      const first = d.samples.find(([t]) => now - t <= SPEED_WINDOW_MS) ?? d.samples[d.samples.length - 1];
      const speed = (e.clientY - first[1]) / Math.max(1, now - first[0]);
      const height = ref.current?.offsetHeight ?? 1;
      if (dy > height * CLOSE_SHARE || (speed > CLOSE_SPEED && dy > 10)) {
        moveSheet(height, true);
        setTimeout(onClose, SLIDE_MS);
      } else {
        moveSheet(0, true);
      }
    },
    onPointerCancel: () => {
      drag.current = null;
      moveSheet(0, true);
    },
  };

  useEffect(() => {
    openSheets++;
    document.documentElement.classList.add('modal-open');
    return () => {
      if (--openSheets === 0) document.documentElement.classList.remove('modal-open');
    };
  }, []);

  // A text selection dragged out of the sheet ends on the backdrop and fires a click there,
  // so only a press that also started on the backdrop closes.
  const pressedBackdrop = useRef(false);

  return (
    <div
      className="sheet-backdrop"
      onPointerDown={(e) => (pressedBackdrop.current = e.target === e.currentTarget)}
      onClick={(e) => {
        if (pressedBackdrop.current && e.target === e.currentTarget) onClose();
        pressedBackdrop.current = false;
      }}
    >
      <div className="sheet" ref={ref} role="dialog" aria-label={title}>
        <header className="sheet-head" {...headHandlers}>
          <h2>{title}</h2>
          <button className="icon-btn sheet-close" onClick={onClose} aria-label="Close">
            <CloseIcon size={26} />
          </button>
        </header>
        <div className="sheet-body">{children}</div>
        {footer && <footer className="sheet-foot">{footer}</footer>}
      </div>
    </div>
  );
}

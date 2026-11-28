import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { tokenRanges } from '../appInfo';

interface Props {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  maxLength?: number;
}

/** Horizontal movement before a touch scrolls the text instead of placing the caret. */
const SCROLL_START_PX = 8;

/**
 * Text field that shows `<<variable>>` tokens as blue boxes. An input can't style parts of
 * its text, so its own text is transparent and a mirror behind it renders the same text
 * with the boxes, shifted by the input's scroll position.
 * Tokens: a tap inside selects the whole token, Backspace right after it deletes it. Other
 * caret moves (arrow keys, the iOS space-bar trackpad) pass through tokens like plain text.
 * A horizontal swipe scrolls long text.
 */
export const TokenInput = forwardRef<HTMLInputElement | null, Props>(function TokenInput({ value, onChange, placeholder, maxLength }, ref) {
  const input = useRef<HTMLInputElement>(null);
  const mirrorText = useRef<HTMLSpanElement>(null);
  useImperativeHandle(ref, () => input.current!, []);

  // A transform instead of the mirror's own scrollLeft: a scrollable div ends its scroll
  // range at a different point than an input, which put the caret on top of the text.
  const syncScroll = () => {
    if (input.current && mirrorText.current) mirrorText.current.style.transform = `translateX(${-input.current.scrollLeft}px)`;
  };
  useLayoutEffect(syncScroll, [value]);

  const ranges = tokenRanges(value);
  const rangesRef = useRef(ranges);
  rangesRef.current = ranges;

  useEffect(() => {
    const el = input.current;
    if (!el) return;
    // The browser scrolls the input to follow the caret; the mirror must follow too.
    const follow = () => {
      if (document.activeElement === el) requestAnimationFrame(syncScroll);
    };
    document.addEventListener('selectionchange', follow);

    // Swipe to scroll long text. Native touch events, because only those can stop the
    // caret from jumping to where the swipe ended.
    let touch: { x: number; y: number; scroll: number; active: boolean } | null = null;
    const start = (e: TouchEvent) => {
      const t = e.touches[0];
      touch = { x: t.clientX, y: t.clientY, scroll: el.scrollLeft, active: false };
    };
    const move = (e: TouchEvent) => {
      if (!touch) return;
      const t = e.touches[0];
      const dx = t.clientX - touch.x;
      if (!touch.active) {
        if (Math.abs(dx) < SCROLL_START_PX || Math.abs(dx) < Math.abs(t.clientY - touch.y)) return;
        touch.active = true;
      }
      e.preventDefault();
      el.scrollLeft = touch.scroll - dx;
      syncScroll();
    };
    const end = (e: TouchEvent) => {
      if (touch?.active && e.cancelable) e.preventDefault();
      touch = null;
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end, { passive: false });
    return () => {
      document.removeEventListener('selectionchange', follow);
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
    };
  }, []);

  /** A tap that lands inside a token selects the whole token. */
  function selectTappedToken(e: React.MouseEvent<HTMLInputElement>) {
    const el = e.currentTarget;
    setTimeout(() => {
      if (el.selectionStart === null || el.selectionStart !== el.selectionEnd) return;
      const pos = el.selectionStart;
      const hit = rangesRef.current.find(([s, end]) => pos > s && pos < end);
      if (hit) el.setSelectionRange(hit[0], hit[1]);
    });
  }

  function deleteToken(e: React.KeyboardEvent<HTMLInputElement>) {
    const el = e.currentTarget;
    if (el.selectionStart === null || el.selectionStart !== el.selectionEnd) return;
    const pos = el.selectionStart;
    const hit =
      e.key === 'Backspace' ? ranges.find(([, end]) => end === pos) : e.key === 'Delete' ? ranges.find(([s]) => s === pos) : undefined;
    if (!hit) return;
    e.preventDefault();
    onChange(value.slice(0, hit[0]) + value.slice(hit[1]));
    setTimeout(() => el.setSelectionRange(hit[0], hit[0]));
  }

  // Plain text between the token ranges, tokens wrapped in boxes.
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const [s, end] of ranges) {
    parts.push(value.slice(last, s), <span key={s} className="token">{value.slice(s, end)}</span>);
    last = end;
  }
  parts.push(value.slice(last));

  return (
    <div className="token-field">
      <div className="input token-mirror" aria-hidden>
        <span ref={mirrorText} className="token-mirror-text">
          {parts}
        </span>
      </div>
      <input
        ref={input}
        className="input"
        placeholder={placeholder}
        maxLength={maxLength}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onClick={selectTappedToken}
        onKeyDown={deleteToken}
        onScroll={syncScroll}
      />
    </div>
  );
});

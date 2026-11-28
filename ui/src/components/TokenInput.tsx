import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { tokenRanges } from '../appInfo';

interface Props {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  maxLength?: number;
}

/**
 * Text field that shows `<<variable>>` tokens as blue boxes. An input can't style parts of
 * its text, so its own text is transparent and a mirror behind it renders the same text
 * with the boxes (same font, padding and scroll position). Tokens behave as one unit:
 * a tap inside selects the whole token, Backspace right after it deletes it.
 */
export const TokenInput = forwardRef<HTMLInputElement | null, Props>(function TokenInput({ value, onChange, placeholder, maxLength }, ref) {
  const input = useRef<HTMLInputElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => input.current!, []);

  const syncScroll = () => {
    if (input.current && mirror.current) mirror.current.scrollLeft = input.current.scrollLeft;
  };
  useLayoutEffect(syncScroll, [value]);

  const ranges = tokenRanges(value);
  const rangesRef = useRef(ranges);
  rangesRef.current = ranges;

  // A caret placed inside a token (tap, arrow keys) selects the whole token. React's onSelect
  // misses some caret moves, the native selectionchange event sees them all.
  useEffect(() => {
    const selectToken = () => {
      const el = input.current;
      if (!el || document.activeElement !== el) return;
      syncScroll();
      if (el.selectionStart === null || el.selectionStart !== el.selectionEnd) return;
      const pos = el.selectionStart;
      const hit = rangesRef.current.find(([start, end]) => pos > start && pos < end);
      if (hit) el.setSelectionRange(hit[0], hit[1]);
    };
    document.addEventListener('selectionchange', selectToken);
    return () => document.removeEventListener('selectionchange', selectToken);
  }, []);

  function deleteToken(e: React.KeyboardEvent<HTMLInputElement>) {
    const el = e.currentTarget;
    if (el.selectionStart === null || el.selectionStart !== el.selectionEnd) return;
    const pos = el.selectionStart;
    const hit =
      e.key === 'Backspace' ? ranges.find(([, end]) => end === pos) : e.key === 'Delete' ? ranges.find(([start]) => start === pos) : undefined;
    if (!hit) return;
    e.preventDefault();
    onChange(value.slice(0, hit[0]) + value.slice(hit[1]));
    setTimeout(() => el.setSelectionRange(hit[0], hit[0]));
  }

  // Plain text between the token ranges, tokens wrapped in boxes.
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const [start, end] of ranges) {
    parts.push(value.slice(last, start), <span key={start} className="token">{value.slice(start, end)}</span>);
    last = end;
  }
  parts.push(value.slice(last));

  return (
    <div className="token-field">
      <div className="input token-mirror" ref={mirror} aria-hidden>
        {parts}
      </div>
      <input
        ref={input}
        className="input"
        placeholder={placeholder}
        maxLength={maxLength}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={deleteToken}
        onScroll={syncScroll}
      />
    </div>
  );
});

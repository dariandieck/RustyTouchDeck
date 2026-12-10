import { useLayoutEffect, useRef, useState } from 'react';
import { svgMarkup } from '../svgIcons';
import { SvgIcon } from './TileIcon';

export interface PickItem {
  value: string;
  label: string;
  svg: string;
  /** Not allowed by config.toml: dimmed with a lock, still pickable. */
  blocked?: boolean;
}

interface Props {
  label: string;
  /** Shown while nothing is chosen. */
  empty: { label: string; svg: string };
  /** Offers `empty` as a choice too. */
  clearable?: boolean;
  groups: { label?: string; items: PickItem[] }[];
  value?: string;
  onPick: (value: string) => void;
}

/** Collapsed: the chosen entry; expanded: all entries by group, each with its SVG (native
 * options can't show any). */
export function ListPicker({ label, empty, clearable, groups, value, onPick }: Props) {
  const [open, setOpen] = useState(false);
  const current = groups.flatMap((g) => g.items).find((i) => i.value === value);
  const root = useRef<HTMLDivElement>(null);
  // Scroll position of the sheet before the list opened. Collapsing the long list would
  // otherwise leave the sheet clamped at its bottom.
  const saved = useRef<{ el: HTMLElement; top: number } | null>(null);

  useLayoutEffect(() => {
    if (open || !saved.current) return;
    saved.current.el.scrollTop = saved.current.top;
    saved.current = null;
  }, [open, value]);

  function toggle() {
    if (!open) {
      const el = scrollParent(root.current);
      saved.current = el ? { el, top: el.scrollTop } : null;
    }
    setOpen(!open);
  }

  function pick(next: string) {
    setOpen(false);
    if (next !== (value ?? '')) onPick(next);
  }

  return (
    <div className="field" ref={root}>
      <span>{label}</span>
      <button className="action-current" onClick={toggle} aria-expanded={open}>
        <ItemLabel {...(current ?? empty)} />
        {current?.blocked && <Lock className="action-lock" />}
        <SvgIcon markup={svgMarkup(open ? 'chevron-up' : 'chevron-down') ?? ''} className="action-caret" />
      </button>
      {open && (
        <div className="action-list">
          {clearable && (
            <button className={!value ? 'on' : ''} onClick={() => pick('')}>
              <ItemLabel {...empty} />
            </button>
          )}
          {groups.map((g) => (
            <div key={g.label ?? ''} className="action-group">
              {g.label && <small className="muted">{g.label}</small>}
              {g.items.map((i) => (
                <button key={i.value} className={[i.value === value && 'on', i.blocked && 'blocked'].filter(Boolean).join(' ')} onClick={() => pick(i.value)}>
                  <ItemLabel {...i} />
                  {i.blocked && <Lock />}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Lock({ className = '' }: { className?: string }) {
  return <SvgIcon markup={svgMarkup('lock') ?? ''} className={`action-caret ${className}`} />;
}

function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p);
    if (overflowY === 'auto' || overflowY === 'scroll') return p;
  }
  return null;
}

function ItemLabel({ svg, label }: { svg: string; label: string }) {
  return (
    <span className="action-label">
      <SvgIcon markup={svgMarkup(svg) ?? ''} className="action-svg" />
      {label}
    </span>
  );
}

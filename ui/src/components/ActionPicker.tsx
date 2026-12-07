import { useLayoutEffect, useRef, useState } from 'react';
import { ACTIONS, GROUPS, actionDef } from '../actions';
import { svgMarkup } from '../svgIcons';
import { SvgIcon } from './TileIcon';

/** Collapsed: the chosen action; expanded: all actions by group, each with its SVG.
 * `blocked`: types config.toml doesn't allow, dimmed with a lock (still pickable). */
export function ActionPicker({ value, blocked = [], onPick }: { value?: string; blocked?: string[]; onPick: (type: string) => void }) {
  const [open, setOpen] = useState(false);
  const current = actionDef(value);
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

  function pick(type: string) {
    setOpen(false);
    if (type !== (value ?? '')) onPick(type);
  }

  return (
    <div className="field" ref={root}>
      <span>Action</span>
      <button className="action-current" onClick={toggle} aria-expanded={open}>
        <ActionLabel svg={current?.svg ?? 'x'} label={current?.label ?? 'None'} />
        {value && blocked.includes(value) && <SvgIcon markup={svgMarkup('lock') ?? ''} className="action-caret action-lock" />}
        <SvgIcon markup={svgMarkup(open ? 'chevron-up' : 'chevron-down') ?? ''} className="action-caret" />
      </button>
      {open && (
        <div className="action-list">
          <button className={!value ? 'on' : ''} onClick={() => pick('')}>
            <ActionLabel svg="x" label="None" />
          </button>
          {GROUPS.map((g) => (
            <div key={g} className="action-group">
              <small className="muted">{g}</small>
              {ACTIONS.filter((a) => a.group === g).map((a) => (
                <button
                  key={a.type}
                  className={[a.type === value && 'on', blocked.includes(a.type) && 'blocked'].filter(Boolean).join(' ')}
                  onClick={() => pick(a.type)}
                >
                  <ActionLabel svg={a.svg} label={a.label} />
                  {blocked.includes(a.type) && <SvgIcon markup={svgMarkup('lock') ?? ''} className="action-caret" />}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p);
    if (overflowY === 'auto' || overflowY === 'scroll') return p;
  }
  return null;
}

function ActionLabel({ svg, label }: { svg: string; label: string }) {
  return (
    <span className="action-label">
      <SvgIcon markup={svgMarkup(svg) ?? ''} className="action-svg" />
      {label}
    </span>
  );
}

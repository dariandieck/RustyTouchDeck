import { useState } from 'react';
import { ACTIONS, GROUPS, actionDef } from '../actions';
import { svgMarkup } from '../svgIcons';
import { SvgIcon } from './TileIcon';

/** Collapsed: the chosen action; expanded: all actions by group, each with its SVG. */
export function ActionPicker({ value, onPick }: { value?: string; onPick: (type: string) => void }) {
  const [open, setOpen] = useState(false);
  const current = actionDef(value);

  function pick(type: string) {
    setOpen(false);
    if (type !== (value ?? '')) onPick(type);
  }

  return (
    <div className="field">
      <span>Action</span>
      <button className="action-current" onClick={() => setOpen(!open)} aria-expanded={open}>
        <ActionLabel svg={current?.svg ?? 'x'} label={current?.label ?? 'None'} />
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
                <button key={a.type} className={a.type === value ? 'on' : ''} onClick={() => pick(a.type)}>
                  <ActionLabel svg={a.svg} label={a.label} />
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ActionLabel({ svg, label }: { svg: string; label: string }) {
  return (
    <span className="action-label">
      <SvgIcon markup={svgMarkup(svg) ?? ''} className="action-svg" />
      {label}
    </span>
  );
}

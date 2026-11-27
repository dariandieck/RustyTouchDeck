import { useState } from 'react';
import type { Page } from '../types';
import { Sheet } from './Sheet';

interface Props {
  page: Page;
  canDelete: boolean;
  onSave: (page: Page) => void;
  onDelete: () => void;
  onShift: (dir: -1 | 1) => void;
  onClose: () => void;
}

export function PageEditor({ page, canDelete, onSave, onDelete, onShift, onClose }: Props) {
  const [draft, setDraft] = useState(page);
  const set = (patch: Partial<Page>) => setDraft((d) => ({ ...d, ...patch }));

  return (
    <Sheet
      title="Edit page"
      onClose={onClose}
      footer={
        <>
          {canDelete && (
            <button
              className="btn danger"
              onClick={() => confirm(`Delete page “${page.name}” with all its buttons?`) && onDelete()}
            >
              Delete
            </button>
          )}
          <span className="spacer" />
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={() => onSave(draft)}>
            Save
          </button>
        </>
      }
    >
      <label className="field">
        <span>Name</span>
        <input className="input" value={draft.name} onChange={(e) => set({ name: e.target.value })} />
      </label>

      <div className="field">
        <span>Type</span>
        <div className="segmented">
          <button className={draft.kind === 'grid' ? 'on' : ''} onClick={() => set({ kind: 'grid' })}>
            Buttons
          </button>
          <button className={draft.kind === 'clipboard' ? 'on' : ''} onClick={() => set({ kind: 'clipboard' })}>
            Clipboard
          </button>
        </div>
      </div>

      {draft.kind === 'grid' && (
        <label className="field">
          <span>Columns: {draft.columns}</span>
          <input
            type="range"
            className="range"
            min={3}
            max={8}
            value={draft.columns}
            style={{ '--pct': `${((draft.columns - 3) / 5) * 100}%` } as React.CSSProperties}
            onChange={(e) => set({ columns: Number(e.target.value) })}
          />
        </label>
      )}

      <div className="field">
        <span>Position</span>
        <div className="row">
          <button className="btn" onClick={() => onShift(-1)}>
            ◀ Move left
          </button>
          <button className="btn" onClick={() => onShift(1)}>
            Move right ▶
          </button>
        </div>
      </div>
    </Sheet>
  );
}

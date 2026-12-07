import { useState } from 'react';
import { portraitColumns } from '../layout';
import { svgMarkup } from '../svgIcons';
import type { Page } from '../types';
import { RangeField } from './RangeField';
import { Sheet } from './Sheet';
import { SvgIcon } from './TileIcon';

interface Props {
  page: Page;
  canDelete: boolean;
  onSave: (page: Page) => void;
  onDelete: () => void;
  onShift: (dir: -1 | 1) => void;
  onClose: () => void;
  /** 1-based position of the page and number of pages. */
  position: number;
  total: number;
}

export function PageEditor({ page, canDelete, onSave, onDelete, onShift, onClose, position, total }: Props) {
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
          <button className={draft.kind === 'mixer' ? 'on' : ''} onClick={() => set({ kind: 'mixer' })}>
            Mixer
          </button>
        </div>
      </div>

      {draft.kind === 'grid' && (
        <>
          <RangeField label="Columns (landscape)" min={3} max={8} value={draft.columns} onChange={(v) => set({ columns: v })} />
          <RangeField
            label="Columns (portrait)"
            min={2}
            max={8}
            value={portraitColumns(draft)}
            onChange={(v) => set({ columnsPortrait: v })}
          />
        </>
      )}

      <div className="field">
        <span className="field-head">
          Position
          <b>
            {position}/{total}
          </b>
        </span>
        <div className="row">
          <button className="btn icon-text" disabled={position <= 1} onClick={() => onShift(-1)}>
            <SvgIcon markup={svgMarkup('chevron-left') ?? ''} />
            Move left
          </button>
          <button className="btn icon-text" disabled={position >= total} onClick={() => onShift(1)}>
            Move right
            <SvgIcon markup={svgMarkup('chevron-right') ?? ''} />
          </button>
        </div>
      </div>
    </Sheet>
  );
}

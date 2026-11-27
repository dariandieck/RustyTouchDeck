import { useState } from 'react';
import { isLayout } from '../layout';
import type { Layout } from '../types';
import { DownloadIcon } from './Icons';
import { Sheet } from './Sheet';

interface Props {
  layout: Layout;
  onImport: (layout: Layout) => void;
  onReset: () => void;
  onClose: () => void;
}

/** Layout as JSON: back up, edit by hand or move to another device. */
export function LayoutSheet({ layout, onImport, onReset, onClose }: Props) {
  const [json, setJson] = useState(() => JSON.stringify(layout, null, 2));
  const [error, setError] = useState('');

  /** Saves the current layout as a .json file (iOS: Files app / share sheet). */
  function download() {
    const blob = new Blob([JSON.stringify(layout, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rustytouchdeck-layout-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function apply() {
    try {
      const parsed = JSON.parse(json);
      if (!isLayout(parsed)) throw new Error('Not a valid layout');
      onImport(parsed);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Invalid JSON');
    }
  }

  return (
    <Sheet
      title="Layout JSON"
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={() => confirm('Replace the current layout with the default layout?') && (onReset(), onClose())}>
            Default layout
          </button>
          <span className="spacer" />
          <button className="btn icon-text" onClick={download} aria-label="Download">
            <DownloadIcon />
            <span className="btn-text">Download</span>
          </button>
          <button className="btn primary" onClick={apply}>
            Apply JSON
          </button>
        </>
      }
    >
      <div className="field">
        <span>Back up or transfer to another device</span>
        <textarea
          className="input mono"
          rows={20}
          value={json}
          onChange={(e) => {
            setJson(e.target.value);
            setError('');
          }}
        />
        {error && <p className="error">{error}</p>}
      </div>
    </Sheet>
  );
}

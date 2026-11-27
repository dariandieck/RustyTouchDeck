import { useState } from 'react';
import { isLayout } from '../layout';
import type { Layout } from '../types';
import { Sheet } from './Sheet';

interface Props {
  layout: Layout;
  onImport: (layout: Layout) => void;
  onReset: () => void;
  onLogout: () => void;
  onClose: () => void;
}

export function SettingsSheet({ layout, onImport, onReset, onLogout, onClose }: Props) {
  const [json, setJson] = useState(() => JSON.stringify(layout, null, 2));
  const [error, setError] = useState('');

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
    <Sheet title="Settings" onClose={onClose}>
      <div className="field">
        <span>Layout as JSON (back up or transfer to another device)</span>
        <textarea
          className="input mono"
          rows={10}
          value={json}
          onChange={(e) => {
            setJson(e.target.value);
            setError('');
          }}
        />
        {error && <p className="error">{error}</p>}
        <div className="row">
          <button className="btn" onClick={apply}>
            Apply JSON
          </button>
          <button className="btn ghost" onClick={() => confirm('Replace the current layout with the default layout?') && (onReset(), onClose())}>
            Default layout
          </button>
        </div>
      </div>
      <div className="field">
        <span>Session</span>
        <div className="row">
          <button className="btn danger" onClick={onLogout}>
            Sign out
          </button>
        </div>
      </div>
    </Sheet>
  );
}

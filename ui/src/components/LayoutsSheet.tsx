import { useEffect, useState } from 'react';
import { api } from '../api';
import { isLayout } from '../layout';
import type { Layout, LayoutInfo } from '../types';
import { CheckIcon, DownloadIcon } from './Icons';
import { Sheet } from './Sheet';

interface Props {
  layout: Layout;
  currentId: string;
  currentName: string;
  /** Saves the current layout, then shows the chosen one. */
  onSelect: (id: string) => void;
  onRename: (name: string) => void;
  /** `copy`: start from the current layout, otherwise from the built-in default. */
  onCreate: (name: string, copy: boolean) => void;
  onImport: (layout: Layout) => void;
  onReset: () => void;
  onClose: () => void;
}

/**
 * Everything about layouts: rename the current one, switch to a saved one (applied only
 * with the Apply button), create a new one and edit the current one as JSON.
 */
export function LayoutsSheet({ layout, currentId, currentName, onSelect, onRename, onCreate, onImport, onReset, onClose }: Props) {
  const [list, setList] = useState<LayoutInfo[] | null>(null);
  const [listError, setListError] = useState('');
  const [listOpen, setListOpen] = useState(false);
  const [chosen, setChosen] = useState(currentId);
  const [newFrom, setNewFrom] = useState<'default' | 'current' | null>(null);
  const [newName, setNewName] = useState('');
  const [jsonOpen, setJsonOpen] = useState(false);

  useEffect(() => {
    api
      .layouts()
      .then(setList)
      .catch((e) => setListError(e.message));
  }, []);

  function create() {
    const copy = newFrom === 'current';
    onCreate(newName.trim() || (copy ? `${currentName} copy` : 'New layout'), copy);
    onClose();
  }

  const chosenName = list?.find((l) => l.id === chosen)?.name;

  return (
    <Sheet
      title="Layouts"
      onClose={onClose}
      footer={
        <>
          <span className="muted small">{chosen !== currentId && chosenName ? `Switch to “${chosenName}”` : ''}</span>
          <span className="spacer" />
          <button
            className="btn primary"
            disabled={chosen === currentId}
            onClick={() => {
              onSelect(chosen);
              onClose();
            }}
          >
            Apply
          </button>
        </>
      }
    >
      <label className="field">
        <span>Current layout</span>
        <input className="input" value={currentName} maxLength={40} onChange={(e) => onRename(e.target.value)} />
      </label>

      <div className="field">
        <span>Saved layouts</span>
        <button className="btn" onClick={() => setListOpen(!listOpen)} aria-expanded={listOpen}>
          {listOpen ? 'Hide saved layouts' : `Show saved layouts${list ? ` (${list.length})` : ''}`}
        </button>
        {listOpen && (
          <>
            {listError && <p className="error">{listError}</p>}
            {!list && !listError && <small className="muted">Loading …</small>}
            <div className="layout-list">
              {list?.map((l) => (
                <button key={l.id} className={l.id === chosen ? 'on' : ''} onClick={() => setChosen(l.id)}>
                  <span>
                    {l.id === currentId ? currentName || l.name : l.name}
                    {l.id === currentId && <small className="muted"> · current</small>}
                  </span>
                  {l.id === chosen && <CheckIcon />}
                </button>
              ))}
            </div>
            <small className="muted">Layouts can only be deleted on the PC: tray icon → Open layouts folder.</small>
          </>
        )}
      </div>

      <div className="field">
        <span>New layout</span>
        <div className="segmented">
          <button className={newFrom === 'default' ? 'on' : ''} onClick={() => setNewFrom(newFrom === 'default' ? null : 'default')}>
            From default
          </button>
          <button className={newFrom === 'current' ? 'on' : ''} onClick={() => setNewFrom(newFrom === 'current' ? null : 'current')}>
            From current
          </button>
        </div>
        {newFrom && (
          <form
            className="row nowrap"
            onSubmit={(e) => {
              e.preventDefault();
              create();
            }}
          >
            <input
              className="input"
              autoFocus
              placeholder="Name of the new layout"
              maxLength={40}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
            <button className="btn primary" disabled={!newName.trim()}>
              Create
            </button>
          </form>
        )}
      </div>

      <div className="field">
        <span>Layout JSON</span>
        <button className="btn" onClick={() => setJsonOpen(!jsonOpen)} aria-expanded={jsonOpen}>
          {jsonOpen ? 'Hide JSON' : 'Show JSON of the current layout'}
        </button>
        {jsonOpen && <JsonEditor layout={layout} onImport={onImport} onReset={onReset} onDone={onClose} />}
      </div>
    </Sheet>
  );
}

/** Current layout as JSON: back up, edit by hand or move to another PC. */
function JsonEditor({ layout, onImport, onReset, onDone }: { layout: Layout; onImport: (l: Layout) => void; onReset: () => void; onDone: () => void }) {
  const [json, setJson] = useState(() => JSON.stringify(layout, null, 2));
  const [error, setError] = useState('');

  /** Saves the current layout as a .json file (iOS: Files app / share sheet). */
  function download() {
    const blob = new Blob([JSON.stringify(layout, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const name = (layout.name || 'layout').replace(/[^\w-]+/g, '-').toLowerCase();
    a.download = `rustytouchdeck-${name}-${new Date().toISOString().slice(0, 10)}.json`;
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
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Invalid JSON');
    }
  }

  return (
    <>
      <textarea
        className="input mono"
        rows={14}
        value={json}
        onChange={(e) => {
          setJson(e.target.value);
          setError('');
        }}
      />
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button className="btn ghost" onClick={() => confirm('Replace the current layout with the default layout?') && (onReset(), onDone())}>
          Reset to default
        </button>
        <span className="spacer" />
        <button className="btn icon-text" onClick={download} aria-label="Download">
          <DownloadIcon />
          <span className="btn-text">Download</span>
        </button>
        <button className="btn primary" onClick={apply}>
          Apply JSON
        </button>
      </div>
    </>
  );
}

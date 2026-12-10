import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { DEFAULT_LAYOUT, MAX_LAYOUT_NAME, cleanLayoutName, layoutNameError } from '../layout';
import { layoutFile, readLayoutFile } from '../layoutFile';
import type { Layout } from '../types';
import { CheckIcon, DownloadIcon } from './Icons';
import { Sheet } from './Sheet';

interface Props {
  layout: Layout;
  currentName: string;
  /** Saves the current layout, then shows the chosen one. */
  onSelect: (name: string) => void;
  onRename: (name: string) => Promise<void>;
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
export function LayoutsSheet({ layout, currentName, onSelect, onRename, onCreate, onImport, onReset, onClose }: Props) {
  const [list, setList] = useState<string[] | null>(null);
  const [listError, setListError] = useState('');
  const [listOpen, setListOpen] = useState(false);
  const [chosen, setChosen] = useState(currentName);
  const [name, setName] = useState(currentName);
  const [newFrom, setNewFrom] = useState<'default' | 'current' | null>(null);
  const [newName, setNewName] = useState('');
  const [jsonOpen, setJsonOpen] = useState(false);

  // Again after a rename.
  useEffect(() => {
    setChosen(currentName);
    setName(currentName);
    api
      .layouts()
      .then(setList)
      .catch((e) => setListError(e.message));
  }, [currentName]);

  const renamed = name.trim();
  const renameError = renamed === currentName ? '' : layoutNameError(renamed, (list ?? []).filter((l) => l !== currentName));
  const created = newName.trim();
  const createError = layoutNameError(created, list ?? []);

  function create() {
    onCreate(created, newFrom === 'current');
    onClose();
  }

  return (
    <Sheet
      title="Layouts"
      fixedHeight
      onClose={onClose}
      footer={
        <>
          <span className="muted small">{chosen !== currentName ? `Switch to “${chosen}”` : ''}</span>
          <span className="spacer" />
          <button
            className="btn primary"
            disabled={chosen === currentName}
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
      <div className="field">
        <span>Current layout</span>
        <form
          className="row nowrap"
          onSubmit={(e) => {
            e.preventDefault();
            onRename(renamed);
          }}
        >
          <input
            className="input"
            aria-label="Name of the current layout"
            value={name}
            maxLength={MAX_LAYOUT_NAME}
            disabled={currentName === DEFAULT_LAYOUT}
            onChange={(e) => setName(cleanLayoutName(e.target.value))}
          />
          {renamed !== currentName && (
            <button className="btn primary" disabled={!renamed || !!renameError}>
              Rename
            </button>
          )}
        </form>
        {renameError && <p className="error">{renameError}</p>}
      </div>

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
                <button key={l} className={l === chosen ? 'on' : ''} onClick={() => setChosen(l)}>
                  <span>
                    {l}
                    {l === currentName && <small className="muted"> (current)</small>}
                  </span>
                  {l === chosen && <CheckIcon />}
                </button>
              ))}
            </div>
            <small className="muted">Layouts can only be deleted on the PC.</small>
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
              maxLength={MAX_LAYOUT_NAME}
              value={newName}
              onChange={(e) => setNewName(cleanLayoutName(e.target.value))}
            />
            <button className="btn primary" disabled={!created || !!createError}>
              Create
            </button>
          </form>
        )}
        {newFrom && createError && <p className="error">{createError}</p>}
      </div>

      <div className="field">
        <span>Layout JSON</span>
        <button className="btn" onClick={() => setJsonOpen(!jsonOpen)} aria-expanded={jsonOpen}>
          {jsonOpen ? 'Hide JSON' : 'Show JSON of the current layout'}
        </button>
        {jsonOpen && <JsonEditor layout={layout} name={currentName} onImport={onImport} onReset={onReset} onDone={onClose} />}
      </div>
    </Sheet>
  );
}

/**
 * Current layout as JSON: back up, edit by hand or move to another PC. The text field
 * shows the layout only; downloaded files also carry the stored images.
 */
function JsonEditor({ layout, name, onImport, onReset, onDone }: { layout: Layout; name: string; onImport: (l: Layout) => void; onReset: () => void; onDone: () => void }) {
  const [json, setJson] = useState(() => JSON.stringify(layout, null, 2));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  /** Saves the current layout with its images as a .json file (iOS: Files app / share sheet). */
  async function download() {
    setBusy(true);
    const blob = new Blob([await layoutFile(layout)], { type: 'application/json' });
    setBusy(false);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${name}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function apply(text: string) {
    setBusy(true);
    setError('');
    try {
      onImport(await readLayoutFile(text));
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Invalid JSON');
    } finally {
      setBusy(false);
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
        <button className="btn" disabled={busy} onClick={() => fileInput.current?.click()}>
          Open file
        </button>
        <button className="btn icon-text" disabled={busy} onClick={download} aria-label="Download">
          <DownloadIcon />
          <span className="btn-text">Download</span>
        </button>
        <button className="btn primary" disabled={busy} onClick={() => apply(json)}>
          Apply JSON
        </button>
      </div>
      <input
        ref={fileInput}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) apply(await file.text());
        }}
      />
    </>
  );
}

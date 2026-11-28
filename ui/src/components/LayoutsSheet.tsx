import { useEffect, useState } from 'react';
import { api } from '../api';
import type { LayoutInfo } from '../types';
import { CheckIcon } from './Icons';
import { Sheet } from './Sheet';

interface Props {
  currentId: string;
  currentName: string;
  onSelect: (id: string) => void;
  onRename: (name: string) => void;
  /** `copy`: start from the current layout, otherwise from the built-in default. */
  onCreate: (name: string, copy: boolean) => void;
  onClose: () => void;
}

/** All layouts stored on the PC: switch, rename the current one, create new ones. */
export function LayoutsSheet({ currentId, currentName, onSelect, onRename, onCreate, onClose }: Props) {
  const [list, setList] = useState<LayoutInfo[] | null>(null);
  const [error, setError] = useState('');
  const [newName, setNewName] = useState('');

  useEffect(() => {
    api
      .layouts()
      .then(setList)
      .catch((e) => setError(e.message));
  }, []);

  function create(copy: boolean) {
    const name = newName.trim() || (copy ? `${currentName} copy` : 'New layout');
    onCreate(name, copy);
    onClose();
  }

  return (
    <Sheet title="Layouts" onClose={onClose}>
      <label className="field">
        <span>Name of this layout</span>
        <input className="input" value={currentName} maxLength={40} onChange={(e) => onRename(e.target.value)} />
      </label>

      <div className="field">
        <span>Layouts on the PC</span>
        {error && <p className="error">{error}</p>}
        {!list && !error && <small className="muted">Loading …</small>}
        <div className="layout-list">
          {list?.map((l) => {
            const current = l.id === currentId;
            return (
              <button
                key={l.id}
                className={current ? 'on' : ''}
                onClick={() => {
                  if (!current) onSelect(l.id);
                  onClose();
                }}
              >
                <span>{current ? currentName || l.name : l.name}</span>
                {current && <CheckIcon />}
              </button>
            );
          })}
        </div>
        <small className="muted">Layouts can only be deleted on the PC: tray icon → Open layouts folder.</small>
      </div>

      <div className="field">
        <span>New layout</span>
        <input className="input" placeholder="Name" maxLength={40} value={newName} onChange={(e) => setNewName(e.target.value)} />
        <div className="row">
          <button className="btn" onClick={() => create(false)}>
            From default
          </button>
          <button className="btn" onClick={() => create(true)}>
            Copy of this layout
          </button>
        </div>
      </div>
    </Sheet>
  );
}

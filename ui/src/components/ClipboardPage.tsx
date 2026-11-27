import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import type { Action } from '../types';

const REFRESH_MS = 3000;

interface Props {
  active: boolean;
  onRun: (action: Action) => Promise<boolean>;
  notify: (text: string) => void;
}

/** Paste/type free text and the PC's clipboard history. */
export function ClipboardPage({ active, onRun, notify }: Props) {
  const [items, setItems] = useState<string[]>([]);
  const [text, setText] = useState('');

  const refresh = useCallback(() => {
    api.clipboard().then(setItems).catch(() => {});
  }, []);

  // Only refresh while the page is visible.
  useEffect(() => {
    if (!active) return;
    refresh();
    const timer = window.setInterval(refresh, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [active, refresh]);

  async function paste(t: string) {
    if (await onRun({ type: 'input.paste', text: t })) notify('Pasted');
  }

  async function clear() {
    await api.clearClipboard().catch(() => {});
    setItems([]);
  }

  return (
    <div className="clip">
      <div className="clip-compose">
        <textarea
          className="input"
          rows={3}
          placeholder="Enter any text …"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="row">
          <button className="btn primary" disabled={!text} onClick={() => paste(text)}>
            Paste
          </button>
          <button className="btn" disabled={!text} onClick={() => onRun({ type: 'input.type', text })}>
            Type
          </button>
          <button className="btn ghost" disabled={!text} onClick={() => setText('')}>
            Clear
          </button>
        </div>
      </div>

      <div className="clip-head">
        <h3>History</h3>
        <button className="btn ghost small" onClick={clear} disabled={items.length === 0}>
          Clear history
        </button>
      </div>
      {items.length === 0 ? (
        <p className="muted">Nothing copied yet. Whatever you copy on the PC shows up here. Tap an entry to paste it on the PC.</p>
      ) : (
        <ul className="clip-list">
          {items.map((t, i) => (
            <li key={`${i}-${t.slice(0, 20)}`}>
              <button className="clip-item" onClick={() => paste(t)}>
                <span className="clip-text">{t}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

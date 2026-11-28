import { useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { normalizeImage } from '../image';
import { VARIABLES, expandVariables, hasVariable, tileText, useAppInfo } from '../appInfo';
import { typedEmoji } from '../icon';
import { EMOJIS } from '../layout';
import { SVG_CATEGORIES, SVG_ICONS } from '../svgIcons';
import type { IconMode, Tile } from '../types';
import { RangeField } from './RangeField';
import { SvgIcon } from './TileIcon';

const MODES: { mode: IconMode; label: string }[] = [
  { mode: 'image', label: 'Image' },
  { mode: 'emoji', label: 'Emoji' },
  { mode: 'svg', label: 'SVG' },
  { mode: 'text', label: 'Text' },
];

interface Props {
  tile: Tile;
  set: (patch: Partial<Tile>) => void;
}

/** Picture of a button: image (or generated placeholder), emoji, built-in SVG or text, plus scale/offset. */
export function IconEditor({ tile, set }: Props) {
  const mode = tile.kind === 'slider' ? 'emoji' : (tile.iconMode ?? 'image');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  async function importImage(source: () => Promise<Blob>) {
    setBusy(true);
    setError('');
    try {
      const data = await normalizeImage(await source());
      const res = await api.uploadImage(data);
      set({ image: res.url, iconMode: 'image' });
      setUrl('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Image could not be loaded');
    } finally {
      setBusy(false);
    }
  }

  const adjusted = (tile.iconScale ?? 1) !== 1 || (tile.iconX ?? 0) !== 0 || (tile.iconY ?? 0) !== 0;

  return (
    <>
      <div className="field">
        <span>Icon</span>
        {tile.kind === 'button' && (
          <div className="segmented">
            {MODES.map((m) => (
              <button key={m.mode} className={mode === m.mode ? 'on' : ''} onClick={() => set({ iconMode: m.mode })}>
                {m.label}
              </button>
            ))}
          </div>
        )}

        {mode === 'svg' && <SvgPicker value={tile.svg} onPick={(svg) => set({ svg })} />}

        {mode === 'text' && <TextEditor tile={tile} set={set} />}

        {mode === 'image' && (
          <>
            <form
              className="row nowrap"
              onSubmit={(e) => {
                e.preventDefault();
                if (url.trim()) importImage(() => api.fetchImage(url.trim()));
              }}
            >
              <input
                className="input"
                type="url"
                inputMode="url"
                autoCapitalize="off"
                autoCorrect="off"
                placeholder="Image URL (https://…)"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
              <button className="btn" disabled={busy || !url.trim()}>
                Load
              </button>
            </form>
            <div className="row">
              <button className="btn" disabled={busy} onClick={() => fileInput.current?.click()}>
                Upload from device
              </button>
              {tile.image && (
                <button className="btn ghost" disabled={busy} onClick={() => set({ image: undefined })}>
                  Remove image
                </button>
              )}
              {busy && <span className="muted small">Loading …</span>}
            </div>
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) importImage(async () => file);
              }}
            />
            {error ? (
              <p className="error">{error}</p>
            ) : null}
          </>
        )}

        {mode === 'emoji' && (
          <>
            <div className="row">
              <input
                className="input icon-input"
                aria-label="Type an emoji"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                value={tile.icon}
                onChange={(e) => {
                  // Only a single emoji: picked below or typed with the emoji keyboard.
                  const emoji = typedEmoji(e.target.value, tile.icon);
                  if (emoji) set({ icon: emoji });
                }}
              />
            </div>
            <div className="emoji-grid">
              {EMOJIS.map((e) => (
                <button key={e} className={tile.icon === e ? 'on' : ''} onClick={() => set({ icon: e })}>
                  {e}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {tile.kind === 'button' && (
        <div className="field">
          <span className="field-head">
            Position in frame
            {adjusted && (
              <button className="link-btn" onClick={() => set({ iconScale: undefined, iconX: undefined, iconY: undefined })}>
                Reset
              </button>
            )}
          </span>
          <div className="adjust">
            <RangeField
              label="Scale"
              min={0.3}
              max={3}
              step={0.05}
              value={tile.iconScale ?? 1}
              format={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => set({ iconScale: v })}
            />
            <RangeField label="Offset X" min={-100} max={100} value={tile.iconX ?? 0} format={(v) => `${v}%`} onChange={(v) => set({ iconX: v })} />
            <RangeField label="Offset Y" min={-100} max={100} value={tile.iconY ?? 0} format={(v) => `${v}%`} onChange={(v) => set({ iconY: v })} />
          </div>
        </div>
      )}
    </>
  );
}

/** Collapsed: only the chosen icon; expanded: search and all icons by category. */
function SvgPicker({ value, onPick }: { value?: string; onPick: (name: string) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const current = SVG_ICONS.find((i) => i.name === value);
  return (
    <>
      <div className="svg-current">
        {current && (
          <div className="emoji-grid svg-grid">
            <button className="on" onClick={() => setOpen(!open)} aria-label={current.name} title={current.name}>
              <SvgIcon markup={current.svg} />
            </button>
          </div>
        )}
        <button className="btn" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? 'Hide icons' : current ? 'Change icon' : 'Choose icon'}
        </button>
      </div>
      {open && <SvgList value={value} query={query} setQuery={setQuery} onPick={onPick} />}
    </>
  );
}

function SvgList({ value, query, setQuery, onPick }: { value?: string; query: string; setQuery: (q: string) => void; onPick: (name: string) => void }) {
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const hits = SVG_ICONS.filter((i) => !q || i.name.includes(q) || i.category.toLowerCase().includes(q));
    return SVG_CATEGORIES.map((c) => ({ category: c, icons: hits.filter((i) => i.category === c) })).filter((g) => g.icons.length);
  }, [query]);

  return (
    <>
      <input
        className="input"
        type="search"
        autoCorrect="off"
        autoCapitalize="off"
        placeholder={`Search ${SVG_ICONS.length} icons`}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {groups.map((g) => (
        <div key={g.category} className="svg-group">
          <small className="muted">{g.category}</small>
          <div className="emoji-grid svg-grid">
            {g.icons.map((i) => (
              <button key={i.name} className={value === i.name ? 'on' : ''} onClick={() => onPick(i.name)} aria-label={i.name} title={i.name}>
                <SvgIcon markup={i.svg} />
              </button>
            ))}
          </div>
        </div>
      ))}
      {!groups.length && <small className="muted">No icon matches.</small>}
    </>
  );
}

/** Keeps the focus (and the on-screen keyboard) in the text field while tapping these buttons. */
const keepFocus = {
  onPointerDown: (e: React.PointerEvent) => e.preventDefault(),
  onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
};

/** Text picture with insertable values (`<<key>>`), e.g. the commit of the running build. */
function TextEditor({ tile, set }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const text = tileText(tile);
  const variables = hasVariable(text);
  const info = useAppInfo(open || variables);

  function insert(key: string) {
    const el = input.current;
    const token = `<<${key}>>`;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    set({ text: text.slice(0, start) + token + text.slice(end), textSource: undefined });
    setOpen(false);
    // Focus within the tap keeps or opens the keyboard; the caret moves after the new text renders.
    el?.focus();
    setTimeout(() => el?.setSelectionRange(start + token.length, start + token.length));
  }

  return (
    <>
      {open && (
        <div className="var-list">
          {VARIABLES.map((v) => (
            <button key={v.key} {...keepFocus} onClick={() => insert(v.key)}>
              <span>{v.label}</span>
              <small className="muted">{info ? v.value(info) : '…'}</small>
            </button>
          ))}
        </div>
      )}
      <div className="row nowrap">
        <input
          ref={input}
          className="input"
          placeholder="Text on the button"
          maxLength={80}
          value={text}
          onChange={(e) => set({ text: e.target.value, textSource: undefined })}
        />
        <button className={`btn${open ? ' on' : ''}`} {...keepFocus} onClick={() => setOpen(!open)} aria-expanded={open}>
          Insert value
        </button>
      </div>
      {variables && <small className="muted">Shows: {expandVariables(text, info)}. Values update with every new build.</small>}
    </>
  );
}

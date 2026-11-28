import { useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { normalizeImage } from '../image';
import { TEXT_SOURCES, infoText, useAppInfo } from '../appInfo';
import { typedEmoji } from '../icon';
import { EMOJIS } from '../layout';
import { SVG_CATEGORIES, SVG_ICONS } from '../svgIcons';
import type { IconMode, TextSource, Tile } from '../types';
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

        {mode === 'text' && <TextSourceEditor tile={tile} set={set} />}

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

/** Own text, or build info of the server that updates with every new build. */
function TextSourceEditor({ tile, set }: Props) {
  const source = tile.textSource ?? 'custom';
  const info = useAppInfo(source !== 'custom');
  return (
    <>
      <select className="input" value={source} onChange={(e) => set({ textSource: e.target.value as TextSource })} aria-label="Text content">
        {TEXT_SOURCES.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
      {source === 'custom' ? (
        <input className="input" placeholder="Text on the button" maxLength={60} value={tile.text ?? ''} onChange={(e) => set({ text: e.target.value })} />
      ) : (
        <small className="muted">{info ? `Currently: ${infoText(info, source)}. Updates with every new build.` : 'Loading …'}</small>
      )}
    </>
  );
}

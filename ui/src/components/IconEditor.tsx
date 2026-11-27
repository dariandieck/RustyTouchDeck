import { useRef, useState } from 'react';
import { api } from '../api';
import { normalizeImage } from '../image';
import { EMOJIS } from '../layout';
import type { Tile } from '../types';
import { RangeField } from './RangeField';

interface Props {
  tile: Tile;
  set: (patch: Partial<Tile>) => void;
}

/** Picture of a button: image (or generated placeholder) vs. emoji, plus scale/offset. */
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
            <button className={mode === 'image' ? 'on' : ''} onClick={() => set({ iconMode: 'image' })}>
              Image
            </button>
            <button className={mode === 'emoji' ? 'on' : ''} onClick={() => set({ iconMode: 'emoji' })}>
              Emoji
            </button>
          </div>
        )}

        {mode === 'image' ? (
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
            ) : (
              <small className="muted">
                {tile.image ? 'Image is stored on the PC.' : 'Without an image, a placeholder with the initials of the label is shown.'}
              </small>
            )}
          </>
        ) : (
          <>
            <div className="row">
              <input className="input icon-input" value={tile.icon} onChange={(e) => set({ icon: e.target.value })} />
              <span className="muted small">Emoji or short text</span>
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
            <RangeField label="Offset X" min={-50} max={50} value={tile.iconX ?? 0} format={(v) => `${v}%`} onChange={(v) => set({ iconX: v })} />
            <RangeField label="Offset Y" min={-50} max={50} value={tile.iconY ?? 0} format={(v) => `${v}%`} onChange={(v) => set({ iconY: v })} />
          </div>
        </div>
      )}
    </>
  );
}

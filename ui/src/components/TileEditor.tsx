import { useRef, useState } from 'react';
import { api } from '../api';
import { RAINBOWS, isRainbow } from '../rainbow';
import { actionDef, effectName, newAction, type Field } from '../actions';
import { toDataUrl } from '../image';
import { canFollowSystem, followedState, type FollowedState } from '../icon';
import { ACTIVE_COLORS, COLORS, ICON_COLORS, NEW_TILE_SVG } from '../layout';
import type { Action, Catalog, CatalogAction, DeckState, Page, SliderBinding, Span, Tile } from '../types';
import { svgMarkup } from '../svgIcons';
import { FileLibrary } from './FileLibrary';
import { ActionPicker } from './ActionPicker';
import { IconEditor } from './IconEditor';
import { CopyIcon, TrashIcon } from './Icons';
import { Sheet } from './Sheet';
import { SvgIcon } from './TileIcon';
import { TileView } from './TileView';

interface Props {
  tile: Tile;
  isNew: boolean;
  pageId: string;
  pages: Page[];
  catalog: Catalog | null;
  onSave: (tile: Tile, targetPageId: string) => void;
  onDelete: () => void;
  onDuplicate: (tile: Tile) => void;
  onTest: (action: Action) => void;
  onClose: () => void;
  /** Live values for the preview (cover, RGB effect picture). */
  state?: DeckState | null;
}

/** Sample state so the preview of a slider shows its fill color. */
const PREVIEW_STATE: DeckState = { volume: 60, muted: false, mic_muted: false, output: null, brightness: 60, keepAwake: true };

/** What a slider tile can control. More bindings: `SliderBinding` in types.ts + `SLIDERS` in TileView. */
const SLIDER_BINDINGS: { value: SliderBinding; label: string; name: string; svg: string }[] = [
  { value: 'volume', label: 'System volume', name: 'Volume', svg: 'volume-low' },
  { value: 'brightness', label: 'Screen brightness', name: 'Brightness', svg: 'sun' },
];

const FOLLOW_LABELS: Record<FollowedState, string> = {
  volume: 'Icon follows system volume',
  mic: 'Icon follows microphone',
  brightness: 'Icon follows brightness',
  awake: 'Icon follows keep screen on',
};

/** Sections of the config.toml entry list. */
const PROGRAM_KINDS: { kind: CatalogAction['kind']; label: string }[] = [
  { kind: 'open', label: 'Open' },
  { kind: 'program', label: 'Program' },
  { kind: 'script', label: 'Script' },
];

/** Largest tile span in both directions; GridPage clamps it to the page. */
const MAX_SPAN = 4;
const SPANS = Array.from({ length: MAX_SPAN }, (_, i) => (i + 1) as Span);

export function TileEditor({ tile, isNew, pageId, pages, catalog, onSave, onDelete, onDuplicate, onTest, onClose, state }: Props) {
  const [draft, setDraft] = useState<Tile>(tile);
  const [target, setTarget] = useState(pageId);
  const def = actionDef(draft.action?.type);
  const set = (patch: Partial<Tile>) => setDraft((d) => ({ ...d, ...patch }));

  /** Update label and SVG automatically as long as the user hasn't changed them. */
  function autoFill(d: Tile, prev: { label?: string; svg?: string }, next: { label?: string; svg?: string | null }): Tile {
    const labelAuto = !d.label || d.label === prev.label || d.label === 'New';
    const svgAuto = !d.svg || d.svg === prev.svg || d.svg === NEW_TILE_SVG;
    return {
      ...d,
      label: labelAuto && next.label ? next.label : d.label,
      svg: svgAuto && next.svg ? next.svg : d.svg,
    };
  }

  function changeType(type: string) {
    // A button without action only shows its picture (e.g. text).
    if (!type) return setDraft((d) => ({ ...d, action: undefined }));
    const next = actionDef(type);
    const action: Action = newAction(type);
    // Device lists start with every known output checked.
    for (const f of next?.fields ?? []) {
      if (f.type === 'outputs' && catalog) action[f.key] = catalog.outputs.map((o) => o.name);
    }
    setDraft((d) => autoFill({ ...d, action }, def ?? {}, next ?? {}));
  }

  function changeSlider(slider: SliderBinding) {
    const prev = SLIDER_BINDINGS.find((b) => b.value === (draft.slider ?? 'volume'));
    const next = SLIDER_BINDINGS.find((b) => b.value === slider);
    setDraft((d) => ({ ...autoFill(d, { label: prev?.name, svg: prev?.svg }, { label: next?.name, svg: next?.svg }), slider }));
  }

  function setParam(key: string, value: unknown) {
    setDraft((d) => ({ ...d, action: { ...(d.action as Action), [key]: value } }));
  }

  function pickProgram(id: string) {
    const prev = catalog?.actions.find((a) => a.id === draft.action?.id);
    const next = catalog?.actions.find((a) => a.id === id);
    setDraft((d) =>
      autoFill(
        { ...d, action: { ...(d.action as Action), id } },
        { label: prev?.name ?? def?.label },
        { label: next?.name },
      ),
    );
  }

  /** The name follows the effect until edited. */
  function pickEffect(effect: string) {
    setDraft((d) =>
      autoFill({ ...d, action: { ...(d.action as Action), effect } }, { label: effectName(d.action?.effect) || def?.label }, { label: effectName(effect) }),
    );
  }

  /** A sound sets its file and where it came from; the name follows the file until edited. */
  function pickSound({ file, url }: SoundPick) {
    const stem = (name?: unknown) => (typeof name === 'string' ? name.replace(/\.[^.]+$/, '') : undefined);
    setDraft((d) =>
      autoFill({ ...d, action: { ...(d.action as Action), file, url } }, { label: stem(d.action?.file) ?? def?.label }, { label: stem(file) }),
    );
  }

  // Big tiles shrink the preview cells so the preview keeps its size.
  const previewCols = Math.max(2, draft.w, draft.h);

  return (
    <Sheet
      title={isNew ? 'New button' : 'Edit button'}
      onClose={onClose}
      footer={
        <>
          {!isNew && (
            <button className="btn danger icon-text" onClick={onDelete} aria-label="Delete">
              <TrashIcon />
              <span className="btn-text">Delete</span>
            </button>
          )}
          {!isNew && (
            <button className="btn ghost icon-text" onClick={() => onDuplicate(draft)} aria-label="Duplicate">
              <CopyIcon />
              <span className="btn-text">Duplicate</span>
            </button>
          )}
          <span className="spacer" />
          {draft.action && (
            <button className="btn ghost" onClick={() => onTest(draft.action!)}>
              Test
            </button>
          )}
          <button className="btn primary" onClick={() => onSave(draft, target)}>
            Save
          </button>
        </>
      }
    >
      <div className="editor-preview">
        <div className="grid preview-grid" style={{ '--cols': previewCols, '--cols-portrait': previewCols } as React.CSSProperties}>
          <TileView tile={draft} editing={false} state={{ ...PREVIEW_STATE, media_cover: state?.media_cover }} onRun={async () => true} />
        </div>
      </div>

      <div className="field">
        <span>Type</span>
        <div className="segmented">
          <button className={draft.kind === 'button' ? 'on' : ''} onClick={() => set({ kind: 'button' })}>
            Button
          </button>
          <button
            className={draft.kind === 'slider' ? 'on' : ''}
            onClick={() =>
              setDraft((d) => ({
                ...d,
                kind: 'slider',
                slider: 'volume',
                action: undefined,
                w: 2,
                label: d.label === 'New' ? 'Volume' : d.label,
                ...(d.svg === NEW_TILE_SVG ? { iconMode: 'svg' as const, svg: 'volume-low' } : {}),
              }))
            }
          >
            Slider
          </button>
        </div>
      </div>

      {draft.kind === 'slider' && (
        <label className="field">
          <span>Controls</span>
          <select className="input" value={draft.slider ?? 'volume'} onChange={(e) => changeSlider(e.target.value as SliderBinding)}>
            {SLIDER_BINDINGS.map((b) => (
              <option key={b.value} value={b.value}>
                {b.label}
              </option>
            ))}
          </select>
        </label>
      )}

      {draft.kind === 'button' && (
        <>
          <ActionPicker value={draft.action?.type} blocked={catalog?.blocked} onPick={changeType} />
          {def?.fields?.map((f) => (
            <FieldInput
              key={f.key}
              field={f}
              value={draft.action?.[f.key]}
              catalog={catalog}
              onChange={(v) => (f.type === 'program' ? pickProgram(v as string) : f.type === 'effect' ? pickEffect(v as string) : f.type === 'sound' ? pickSound(v as SoundPick) : setParam(f.key, v))}
            />
          ))}
        </>
      )}

      <label className="field">
        <span>Name</span>
        <input className="input" value={draft.label} onChange={(e) => set({ label: e.target.value })} />
      </label>

      <IconEditor tile={draft} set={set} />

      {canFollowSystem(draft) && (
        <label className="check">
          <input
            type="checkbox"
            checked={!!(draft.iconFollowsSystem ?? draft.iconFollowsVolume)}
            onChange={(e) => set({ iconFollowsSystem: e.target.checked, iconFollowsVolume: undefined })}
          />
          {FOLLOW_LABELS[followedState(draft) ?? 'volume']}
        </label>
      )}

      {(draft.iconMode === 'svg' || (draft.iconMode === 'text' && draft.kind === 'button')) && (
        <ColorField
          label={draft.iconMode === 'svg' ? 'Icon color' : 'Text color'}
          colors={ICON_COLORS}
          value={draft.iconColor ?? ICON_COLORS[0]}
          onChange={(iconColor) => set({ iconColor })}
        />
      )}

      <ColorField label="Color" colors={COLORS} value={draft.color} onChange={(color) => set({ color })} />

      {def?.active && (
        <ColorField
          label="Border when active"
          colors={ACTIVE_COLORS}
          value={draft.activeColor ?? ACTIVE_COLORS[0]}
          onChange={(activeColor) => set({ activeColor })}
        />
      )}

      {draft.kind === 'slider' && (
        <ColorField
          label="Slider fill"
          colors={ACTIVE_COLORS}
          value={draft.fillColor ?? ACTIVE_COLORS[0]}
          onChange={(fillColor) => set({ fillColor })}
        />
      )}

      <div className="field">
        <span className="field-head">
          Size
          <b>
            {draft.w}×{draft.h}
          </b>
        </span>
        <div className="size-picker" role="group" aria-label="Size">
          {SPANS.map((h) =>
            SPANS.map((w) => (
              <button
                key={`${w}x${h}`}
                className={w <= draft.w && h <= draft.h ? 'on' : ''}
                onClick={() => set({ w, h })}
                aria-label={`${w}×${h}`}
              />
            )),
          )}
        </div>
      </div>

      {pages.filter((p) => p.kind === 'grid').length > 1 && (
        <label className="field">
          <span>Page</span>
          <select className="input" value={target} onChange={(e) => setTarget(e.target.value)}>
            {pages
              .filter((p) => p.kind === 'grid')
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </label>
      )}
    </Sheet>
  );
}

function FieldInput({ field, value, catalog, onChange }: { field: Field; value: unknown; catalog: Catalog | null; onChange: (v: unknown) => void }) {
  const help = field.help && <small className="muted">{field.help}</small>;

  switch (field.type) {
    case 'program':
      return (
        <label className="field">
          <span className="program-label">
            {field.label}
            {catalog?.actions.some((a) => a.id === value && a.blocked) && <SvgIcon markup={svgMarkup('lock') ?? ''} className="program-lock" />}
          </span>
          <select className="input" value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value)}>
            <option value="" disabled>
              {catalog?.actions.length ? 'Select from config.toml ...' : 'No actions in config.toml'}
            </option>
            {PROGRAM_KINDS.map((k) => {
              const items = catalog?.actions.filter((a) => a.kind === k.kind) ?? [];
              return (
                items.length > 0 && (
                  <optgroup key={k.kind} label={k.label}>
                    {items.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.blocked ? `${a.name} (blocked)` : a.name}
                      </option>
                    ))}
                  </optgroup>
                )
              );
            })}
          </select>
        </label>
      );

    case 'effect':
      return (
        <label className="field">
          <span>{field.label}</span>
          <select className="input" value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value)}>
            <option value="" disabled>
              {catalog?.effects?.length ? 'Select from config.toml ...' : 'No effects in config.toml'}
            </option>
            {catalog?.effects?.map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </select>
        </label>
      );

    case 'output':
      return (
        <label className="field">
          <span>{field.label}</span>
          <select className="input" value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value)}>
            <option value="" disabled={!field.optional}>
              {field.optional ? 'Default output' : 'Select ...'}
            </option>
            {catalog?.outputs.map((d) => (
              <option key={d.id} value={d.name}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
      );

    case 'outputs': {
      const selected = new Set((value as string[]) ?? []);
      const toggle = (name: string) => {
        const next = new Set(selected);
        if (next.has(name)) next.delete(name);
        else next.add(name);
        onChange([...next]);
      };
      return (
        <div className="field">
          <span>{field.label}</span>
          <div className="checklist">
            {catalog?.outputs.map((d) => (
              <label key={d.id} className="check">
                <input type="checkbox" checked={selected.has(d.name)} onChange={() => toggle(d.name)} />
                {d.name}
              </label>
            ))}
          </div>
        </div>
      );
    }

    case 'select':
      return (
        <label className="field">
          <span>{field.label}</span>
          <select className="input" value={(value as string) ?? field.default ?? ''} onChange={(e) => onChange(e.target.value)}>
            {field.options?.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      );

    case 'sound':
      return <SoundField label={field.label} value={value as string | undefined} onChange={onChange} />;

    case 'json':
      return <JsonInput field={field} value={value} onChange={onChange} />;

    case 'number':
      return (
        <label className="field">
          <span>{field.label}</span>
          <input
            className="input"
            type="number"
            inputMode="numeric"
            min={field.min}
            max={field.max}
            value={(value as number) ?? ''}
            onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))}
          />
          {help}
        </label>
      );

    case 'textarea':
      return (
        <label className="field">
          <span>{field.label}</span>
          <textarea className="input" rows={3} placeholder={field.placeholder} value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value)} />
          {help}
        </label>
      );

    default:
      return (
        <label className="field">
          <span>{field.label}</span>
          <input
            className="input"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={field.type === 'url' ? false : undefined}
            inputMode={field.type === 'url' ? 'url' : undefined}
            placeholder={field.placeholder}
            value={(value as string) ?? ''}
            onChange={(e) => onChange(e.target.value)}
          />
          {help}
        </label>
      );
  }
}

function JsonInput({ field, value, onChange }: { field: Field; value: unknown; onChange: (v: unknown) => void }) {
  const [text, setText] = useState(() => JSON.stringify(value ?? field.default ?? null, null, 2));
  const [error, setError] = useState('');

  function commit(t: string) {
    setText(t);
    try {
      onChange(JSON.parse(t));
      setError('');
    } catch {
      setError('Invalid JSON');
    }
  }

  return (
    <label className="field">
      <span>{field.label}</span>
      <textarea className="input mono" rows={6} value={text} onChange={(e) => commit(e.target.value)} />
      {error ? <p className="error">{error}</p> : field.help && <small className="muted">{field.help}</small>}
    </label>
  );
}

export function ColorField({ label, colors, value, onChange }: { label: string; colors: string[]; value: string; onChange: (c: string) => void }) {
  return (
    <div className="field">
      <span>{label}</span>
      <div className="swatches">
        {colors.map((c) => (
          <button key={c} className={value === c ? 'on' : ''} style={{ background: c }} onClick={() => onChange(c)} aria-label={c} />
        ))}
        {RAINBOWS.map((r) => (
          <button key={r.value} className={`${r.value}${value === r.value ? ' on' : ''}`} onClick={() => onChange(r.value)} aria-label={r.label} title={r.label} />
        ))}
        <input type="color" value={isRainbow(value) ? colors[0] : value} onChange={(e) => onChange(e.target.value)} aria-label={`${label}: custom color`} />
      </div>
    </div>
  );
}

type SoundPick = { file: string; url?: string };

/** Must match `SOUNDS.max_upload` in src/http/files.rs. */
const MAX_SOUND_MB = 12;

/** Soundboard file: picked from the PC, uploaded from this device or downloaded by the PC. */
function SoundField({ label, value, onChange }: { label: string; value?: string; onChange: (v: SoundPick) => void }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  async function store(job: () => Promise<SoundPick>) {
    setBusy(true);
    setError('');
    try {
      onChange(await job());
      setUrl('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sound could not be loaded');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="field">
      <span className="field-head">
        {label}
        <b>{value ?? 'None'}</b>
      </span>
      <form
        className="row nowrap"
        onSubmit={(e) => {
          e.preventDefault();
          const u = url.trim();
          if (u) store(async () => ({ file: (await api.fetchSound(u)).name, url: u }));
        }}
      >
        <input
          className="input"
          type="url"
          inputMode="url"
          autoCapitalize="off"
          autoCorrect="off"
          placeholder="Sound URL (https://…)"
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
        <FileLibrary load={api.sounds} value={value} onPick={(file) => onChange({ file })} />
        {busy && <span className="muted small">Loading …</span>}
      </div>
      <input
        ref={fileInput}
        type="file"
        accept="audio/*,.mp3,.wav,.ogg,.oga,.flac,.m4a,.aac"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          if (file.size > MAX_SOUND_MB * 1024 * 1024) return setError(`File too large (max ${MAX_SOUND_MB} MB)`);
          store(async () => ({ file: (await api.uploadSound(await toDataUrl(file), file.name)).name }));
        }}
      />
      {error && <p className="error">{error}</p>}
    </div>
  );
}

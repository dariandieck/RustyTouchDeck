import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { VOLUME_HOLD_MS, useGrabSlider } from '../grabSlider';
import { volumeSvg } from '../icon';
import { ACTIVE_COLORS, COLORS, ICON_COLORS } from '../layout';
import { svgMarkup } from '../svgIcons';
import type { Action, AudioDevice, DeckState, MixerState, Page, Tile } from '../types';
import { IconEditor } from './IconEditor';
import { PencilIcon } from './Icons';
import { Sheet } from './Sheet';
import { plainColor, rainbowClass } from '../rainbow';
import { ColorField } from './TileEditor';
import { SvgIcon, TileIcon } from './TileIcon';

/** Apps start and stop playing; a slow poll is enough, and only while the page is shown. */
const REFRESH_MS = 2000;
const SEND_INTERVAL_MS = 80;
/** After a drag the local value wins until the server reports the new one. */
const HOLD_LOCAL_MS = 1500;
const MASTER = 'master';
const SYSTEM = 'system';

interface Props {
  page: Page;
  active: boolean;
  editing: boolean;
  /** Live values for live pictures (cover, RGB effect). */
  state: DeckState | null;
  onRun: (action: Action, silent?: boolean) => Promise<boolean>;
  /** Opens the editor for the look of a row (a tile with `app`, stored in the page). */
  onEditRow: (edit: RowEdit) => void;
}

interface Row {
  app: string;
  name: string;
  volume: number;
  muted: boolean;
  setVolume: (v: number) => void;
  toggleMute: () => void;
}

/** Look of a row that was never customized: like a default button, with the app's own icon. */
function defaultStyle(app: string): Tile {
  return { id: `mixer-${app}`, kind: 'button', label: '', icon: '', color: COLORS[0], w: 1, h: 1, app };
}

/**
 * Like the Windows volume mixer: device volume and output, then one slider per playing app.
 * Each row can be styled like a button (picture, colors, name) and hidden.
 */
export function MixerPage({ page, active, editing, state, onRun, onEditRow }: Props) {
  const [mixer, setMixer] = useState<MixerState | null>(null);
  const [error, setError] = useState(false);
  const [devices, setDevices] = useState<AudioDevice[] | null>(null);

  const refresh = useCallback(() => {
    if (document.hidden) return;
    api
      .mixer()
      .then((m) => {
        setMixer(m);
        setError(false);
      })
      .catch(() => setError(true));
  }, []);

  useEffect(() => {
    if (!active) return;
    refresh();
    const timer = window.setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [active, refresh]);

  async function run(action: Action) {
    if (await onRun(action)) refresh();
  }

  function toggleDevices() {
    if (devices) return setDevices(null);
    api
      .catalog()
      .then((c) => setDevices(c.outputs))
      .catch(() => {});
  }

  async function pickDevice(d: AudioDevice) {
    setDevices(null);
    if (!d.default) await run({ type: 'audio.output_set', device: d.id });
  }

  const styleOf = (app: string) => page.tiles.find((t) => t.app === app);

  if (!mixer) return <div className="mixer">{error && <p className="muted">Mixer not available</p>}</div>;
  const { device, apps } = mixer;

  const master: Row = {
    app: MASTER,
    name: 'Master',
    volume: device.volume,
    muted: device.muted,
    setVolume: (v) => onRun({ type: 'audio.volume_set', value: v }, true),
    toggleMute: () => run({ type: 'audio.mute_toggle' }),
  };
  const rows: Row[] = apps.map((a) => ({
    app: a.id,
    name: a.name,
    volume: a.volume,
    muted: a.muted,
    setVolume: (v) => onRun({ type: 'audio.app_volume', app: a.id, value: v }, true),
    toggleMute: () => run({ type: 'audio.app_mute_toggle', app: a.id }),
  }));

  const renderRow = (row: Row) => {
    const custom = styleOf(row.app);
    const tile = custom ?? defaultStyle(row.app);
    if (tile.hidden && !editing) return null;
    return (
      <MixerRow
        key={row.app}
        row={row}
        tile={tile}
        state={state}
        editing={editing}
        onEdit={() => onEditRow({ tile, name: row.name, custom: !!custom })}
      />
    );
  };

  return (
    <div className="mixer">
      <button className="mixer-device" onClick={toggleDevices} aria-expanded={!!devices} disabled={editing}>
        <span>{device.output ?? 'Output'}</span>
        <SvgIcon markup={svgMarkup(devices ? 'chevron-up' : 'chevron-down') ?? ''} className="mixer-caret" />
      </button>
      {devices && (
        <div className="mixer-devices">
          {devices.map((d) => (
            <button key={d.id} className={d.default ? 'on' : ''} onClick={() => pickDevice(d)}>
              {d.name}
            </button>
          ))}
        </div>
      )}
      {renderRow(master)}
      <div className="mixer-apps">{rows.map(renderRow)}</div>

    </div>
  );
}

/** What the picture frame shows: the row's own picture, or in 'app' mode the app's icon. */
function pictureTile(tile: Tile, volume: number, muted: boolean): Tile {
  if (tile.iconMode && tile.iconMode !== 'app') return tile;
  if (tile.app === MASTER) return { ...tile, iconMode: 'svg', svg: volumeSvg(volume, muted) };
  if (tile.app === SYSTEM) return { ...tile, iconMode: 'svg', svg: 'bell' };
  return { ...tile, iconMode: 'image', image: api.mixerIcon(tile.app ?? ''), imageUrl: undefined };
}

interface RowProps {
  row: Row;
  tile: Tile;
  state: DeckState | null;
  editing: boolean;
  onEdit?: () => void;
  /** Editor preview: shows the look only. */
  preview?: boolean;
}

/** Picture tile (mute) and a track like the slider tile: rest the finger, then move sideways. */
function MixerRow({ row, tile, state, editing, onEdit, preview }: RowProps) {
  const [local, setLocal] = useState<number | null>(null);
  const lastSent = useRef(0);
  const trailing = useRef<number | undefined>(undefined);
  const release = useRef<number | undefined>(undefined);
  const pointerType = useRef('');
  const value = local ?? row.volume;
  const name = tile.label || row.name;
  const inactive = editing || !!preview;

  useEffect(
    () => () => {
      window.clearTimeout(trailing.current);
      window.clearTimeout(release.current);
    },
    [],
  );

  function change(v: number) {
    window.clearTimeout(release.current);
    window.clearTimeout(trailing.current);
    setLocal(v);
    const fire = () => {
      lastSent.current = Date.now();
      row.setVolume(v);
    };
    const wait = SEND_INTERVAL_MS - (Date.now() - lastSent.current);
    if (wait <= 0) fire();
    else trailing.current = window.setTimeout(fire, wait);
    release.current = window.setTimeout(() => setLocal(null), HOLD_LOCAL_MS);
  }

  const { ref, grabbed, handlers } = useGrabSlider({ value, min: 0, max: 100, disabled: inactive, mode: 'hold', holdMs: VOLUME_HOLD_MS, onChange: change });
  // Moving a muted app's slider unmutes it on the PC, so the drag shows it unmuted.
  const shownMuted = row.muted && local === null;
  const style = {
    '--c': plainColor(tile.color),
    '--fill': plainColor(tile.fillColor),
    '--pad': (tile.iconPadding ?? 100) / 100,
  } as React.CSSProperties;

  const rowHandlers =
    preview || !onEdit
      ? {}
      : {
          onPointerDown: (e: React.PointerEvent) => {
            pointerType.current = e.pointerType;
          },
          // Right-click edits directly; Android fires contextmenu on a touch long press too.
          onContextMenu: (e: React.MouseEvent) => {
            if (pointerType.current !== 'mouse') return;
            e.preventDefault();
            onEdit();
          },
          // In edit mode a tap anywhere on the row edits it (and must not leave edit mode).
          onClickCapture: (e: React.MouseEvent) => {
            if (!editing) return;
            e.stopPropagation();
            e.preventDefault();
            onEdit();
          },
        };

  const classes = ['mixer-row', shownMuted ? 'muted' : '', tile.hidden ? 'mixer-hidden' : '', editing && !preview ? 'mixer-editing' : ''].filter(Boolean).join(' ');

  return (
    <div className={classes} style={style} {...rowHandlers}>
      <div className="mixer-icon-wrap">
        <button
          className={`tile mixer-icon ${rainbowClass(tile.color)}${inactive ? ' tile-editing' : ''}`}
          // .tile sets its own default color, so the row's color is set here again.
          style={style}
          onClick={inactive ? undefined : row.toggleMute}
          tabIndex={preview ? -1 : 0}
          aria-label={`${shownMuted ? 'Unmute' : 'Mute'} ${name}`}
          aria-pressed={shownMuted}
        >
          <TileIcon tile={pictureTile(tile, value, shownMuted)} fallbackLabel={name} state={state} />
          {shownMuted && (
            <span className="mixer-mute-badge">
              <SvgIcon markup={svgMarkup('volume-mute') ?? ''} />
            </span>
          )}
        </button>
        {editing && !preview && (
          <button className="corner-btn corner-edit" aria-label={`Edit ${name}`}>
            <PencilIcon size={14} />
          </button>
        )}
      </div>
      <div
        ref={ref}
        className={`mixer-track ${rainbowClass(tile.color)}${grabbed ? ' grabbed' : ''}`}
        role="slider"
        aria-label={name}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(value)}
        tabIndex={inactive ? -1 : 0}
        {...handlers}
      >
        <div className={`mixer-fill ${rainbowClass(tile.fillColor)}`} style={{ width: `${value}%` }} />
        <span className="mixer-name">{name}</span>
        <span className="mixer-value">{Math.round(value)}</span>
      </div>
    </div>
  );
}

export interface RowEdit {
  tile: Tile;
  /** Name the PC reports, shown while the row has no own name. */
  name: string;
  /** Saved in the page (else the default look). */
  custom: boolean;
}

interface EditorProps extends RowEdit {
  state: DeckState | null;
  onSave: (tile: Tile) => void;
  onReset: () => void;
  onClose: () => void;
}

/** Same picture and color settings as a button, plus hiding the row. */
export function MixerRowEditor({ tile, name, custom, state, onSave, onReset, onClose }: EditorProps) {
  const [draft, setDraft] = useState(tile);
  const set = (patch: Partial<Tile>) => setDraft((d) => ({ ...d, ...patch }));
  const mode = draft.iconMode ?? 'app';
  // The default pictures of master and system sounds are line icons too.
  const lineIcon = mode === 'svg' || mode === 'text' || (mode === 'app' && (draft.app === MASTER || draft.app === SYSTEM));
  const sample: Row = { app: draft.app ?? '', name, volume: 60, muted: false, setVolume: () => {}, toggleMute: () => {} };

  return (
    <Sheet
      title="Edit slider"
      onClose={onClose}
      footer={
        <>
          {custom && (
            <button className="btn ghost" onClick={onReset}>
              Reset
            </button>
          )}
          <span className="spacer" />
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={() => onSave(draft)}>
            Save
          </button>
        </>
      }
    >
      <div className="editor-preview mixer-preview">
        <MixerRow row={sample} tile={{ ...draft, hidden: false }} state={state} editing={false} preview />
      </div>

      <label className="field">
        <span>Name</span>
        <input className="input" placeholder={name} value={draft.label} onChange={(e) => set({ label: e.target.value })} />
      </label>

      <label className="check">
        <input type="checkbox" checked={!!draft.hidden} onChange={(e) => set({ hidden: e.target.checked || undefined })} />
        Hidden
      </label>

      <IconEditor tile={draft} set={set} />

      {lineIcon && (
        <ColorField
          label={mode === 'text' ? 'Text color' : 'Icon color'}
          colors={ICON_COLORS}
          value={draft.iconColor ?? ICON_COLORS[0]}
          onChange={(iconColor) => set({ iconColor })}
        />
      )}
      <ColorField label="Color" colors={COLORS} value={draft.color} onChange={(color) => set({ color })} />
      <ColorField
        label="Slider fill"
        colors={ACTIVE_COLORS}
        value={draft.fillColor ?? ACTIVE_COLORS[0]}
        onChange={(fillColor) => set({ fillColor })}
      />
    </Sheet>
  );
}

import { useRef, useState } from 'react';
import { MIN_BRIGHTNESS, actionDef } from '../actions';
import { VOLUME_HOLD_MS, useGrabSlider } from '../grabSlider';
import { systemIcon, wiggleStyle } from '../icon';
import { isRainbow, plainColor, rainbowClass } from '../rainbow';
import { svgMarkup } from '../svgIcons';
import type { Action, DeckState, SliderBinding, Tile } from '../types';
import { CloseIcon, PencilIcon } from './Icons';
import { SvgIcon, TileIcon } from './TileIcon';

interface Props {
  tile: Tile;
  editing: boolean;
  state: DeckState | null;
  onRun: (action: Action, silent?: boolean) => Promise<boolean>;
  dragOffset?: { x: number; y: number } | null;
  isDropTarget?: boolean;
  handlers?: React.HTMLAttributes<HTMLElement>;
  onEdit?: () => void;
  onDelete?: () => void;
  /** Span on the page, clamped to its columns and rows. Missing = the tile's own size. */
  span?: { w: number; h: number };
}

/** Badge buttons must not start a drag of the tile underneath. */
const stopPointer = (e: React.PointerEvent) => e.stopPropagation();

/**
 * A tile in a wrapper: the wrapper takes the grid slot, wiggle and drag;
 * the edit-mode badges sit on its corners (outside the clipped tile).
 */
export function TileView({ tile, editing, state, onRun, dragOffset, isDropTarget, handlers = {}, onEdit, onDelete, span = tile }: Props) {
  const [flash, setFlash] = useState<'ok' | 'err' | null>(null);
  const def = actionDef(tile.action?.type);

  const wrapStyle = {
    gridColumn: `span ${span.w}`,
    gridRow: `span ${span.h}`,
    transform: dragOffset ? `translate(${dragOffset.x}px, ${dragOffset.y}px) scale(1.05)` : undefined,
    zIndex: dragOffset ? 10 : undefined,
    ...(editing ? wiggleStyle(tile.id, span.w, span.h) : {}),
  } as React.CSSProperties;

  const wrapClasses = ['tile-wrap', editing ? 'wiggle' : '', dragOffset ? 'tile-dragging' : '', isDropTarget ? 'tile-drop' : '']
    .filter(Boolean)
    .join(' ');

  const classes = ['tile', rainbowClass(tile.color), span.w > 1 || span.h > 1 ? 'tile-big' : '', editing ? 'tile-editing' : '', flash ? `tile-${flash}` : '']
    .filter(Boolean)
    .join(' ');
  const style = {
    '--c': plainColor(tile.color),
    '--active': plainColor(tile.activeColor),
    '--fill': plainColor(tile.fillColor),
    '--pad': tile.kind === 'slider' ? undefined : (tile.iconPadding ?? 100) / 100,
  } as React.CSSProperties;
  const name = tile.label || def?.label || 'Button';

  const active = tile.kind !== 'slider' && !!(state && tile.action && def?.active?.(state, tile.action));
  const ring = active && isRainbow(tile.activeColor);

  let body;
  if (tile.kind === 'slider') {
    const vertical = span.h > span.w;
    body = <SliderTile tile={tile} style={style} className={`${classes} tile-slider${vertical ? ' vertical' : ''}`} vertical={vertical} editing={editing} state={state} onRun={onRun} />;
  } else {
    const press = async () => {
      if (editing || !tile.action) return;
      const ok = await onRun(tile.action);
      // Toggles show their state with the active border; a green flash would hide it.
      if (ok && def?.active) return;
      setFlash(ok ? 'ok' : 'err');
      window.setTimeout(() => setFlash(null), 450);
    };
    body = (
      <button className={`${classes}${active ? ' tile-active' : ''}${ring ? ' tile-ringed' : ''}`} style={style} onClick={press} aria-label={name}>
        <TileIcon tile={state ? systemIcon(tile, state) : tile} fallbackLabel={def?.label} state={state} />
      </button>
    );
  }

  return (
    <div className={wrapClasses} style={wrapStyle} data-tile-id={tile.id} {...handlers}>
      {/* The tile clips its content, so a rainbow border is a box behind it. */}
      {ring && <span className={`tile-ring ${tile.activeColor}`} />}
      {body}
      {editing && onDelete && (
        <button className="corner-btn corner-delete" onPointerDown={stopPointer} onClick={onDelete} aria-label={`Delete ${name}`}>
          <CloseIcon size={14} />
        </button>
      )}
      {editing && onEdit && (
        <button className="corner-btn corner-edit" onPointerDown={stopPointer} onClick={onEdit} aria-label={`Edit ${name}`}>
          <PencilIcon size={14} />
        </button>
      )}
    </div>
  );
}

const SEND_INTERVAL_MS = 80;

/** What each slider binding sets and reads. Only server actions are throttled. */
const SLIDERS: Record<SliderBinding, { action: string; min: number; read: (s: DeckState) => number; throttle: boolean; label: string }> = {
  volume: { action: 'audio.volume_set', min: 0, read: (s) => s.volume, throttle: true, label: 'Volume' },
  brightness: { action: 'screen.brightness', min: MIN_BRIGHTNESS, read: (s) => s.brightness, throttle: false, label: 'Brightness' },
};

/**
 * Slider tile: the whole tile is the track. Rest the finger briefly anywhere on it,
 * then movement along it changes the value relatively; it never jumps to the finger. It runs
 * along the longer side: left to right, or bottom to top on tiles taller than wide.
 */
function SliderTile({
  tile,
  style,
  className,
  vertical,
  editing,
  state,
  onRun,
}: {
  tile: Tile;
  style: React.CSSProperties;
  className: string;
  vertical: boolean;
  editing: boolean;
  state: DeckState | null;
  onRun: (action: Action, silent?: boolean) => Promise<boolean>;
}) {
  const binding = SLIDERS[tile.slider ?? 'volume'] ?? SLIDERS.volume;
  const { min } = binding;
  // While dragging, the local value wins; afterwards the reported state again.
  const [local, setLocal] = useState<number | null>(null);
  const lastSent = useRef(0);
  const trailing = useRef<number | undefined>(undefined);
  const release = useRef<number | undefined>(undefined);
  const value = local ?? (state ? binding.read(state) : min);

  function send(v: number) {
    window.clearTimeout(trailing.current);
    const fire = () => {
      lastSent.current = Date.now();
      onRun({ type: binding.action, value: v }, true);
    };
    const wait = binding.throttle ? SEND_INTERVAL_MS - (Date.now() - lastSent.current) : 0;
    if (wait <= 0) fire();
    else trailing.current = window.setTimeout(fire, wait);
  }

  function change(v: number) {
    if (v === value && local !== null) return;
    window.clearTimeout(release.current);
    setLocal(v);
    send(v);
    release.current = window.setTimeout(() => setLocal(null), 1500);
  }

  const { ref, grabbed, handlers } = useGrabSlider({ value, min, max: 100, step: 1, disabled: editing, mode: 'hold', holdMs: VOLUME_HOLD_MS, vertical, onChange: change });
  const filled = `${((value - min) / (100 - min)) * 100}%`;

  return (
    <div className={`${className}${grabbed ? ' grabbed' : ''}`} style={style}>
      <div
        ref={ref}
        className="slider-track"
        role="slider"
        aria-orientation={vertical ? 'vertical' : 'horizontal'}
        aria-label={tile.label || binding.label}
        aria-valuemin={min}
        aria-valuemax={100}
        aria-valuenow={Math.round(value)}
        tabIndex={editing ? -1 : 0}
        {...handlers}
      >
        <div className={`slider-fill ${rainbowClass(tile.fillColor)}`} style={vertical ? { height: filled } : { width: filled }} />
        <SliderIcon tile={tile} muted={!!state?.muted} value={Math.round(value)} />
        <span className="slider-value">{Math.round(value)}%</span>
      </div>
    </div>
  );
}

/** Emoji or SVG next to the slider value. Scale and offset move it like the picture of a button. */
function SliderIcon({ tile, muted, value }: { tile: Tile; muted: boolean; value: number }) {
  const shown = systemIcon(tile, { volume: value, brightness: value, muted, mic_muted: null, keepAwake: false });
  const style = { transform: `translate(${tile.iconX ?? 0}%, ${tile.iconY ?? 0}%) scale(${tile.iconScale ?? 1})` };
  const svg = tile.iconMode === 'svg' ? svgMarkup(shown.svg) : undefined;
  return (
    <span className="slider-icon" style={style}>
      {svg ? <SvgIcon markup={svg} className="slider-svg" color={tile.iconColor} /> : shown.icon}
    </span>
  );
}

import { useRef, useState } from 'react';
import { actionDef } from '../actions';
import { wiggleStyle } from '../icon';
import type { Action, AudioState, Tile } from '../types';
import { CloseIcon, PencilIcon } from './Icons';
import { TileIcon } from './TileIcon';

interface Props {
  tile: Tile;
  editing: boolean;
  audio: AudioState | null;
  onRun: (action: Action, silent?: boolean) => Promise<boolean>;
  dragOffset?: { x: number; y: number } | null;
  isDropTarget?: boolean;
  handlers?: React.HTMLAttributes<HTMLElement>;
  onEdit?: () => void;
  onDelete?: () => void;
}

/** Badge buttons must not start a drag of the tile underneath. */
const stopPointer = (e: React.PointerEvent) => e.stopPropagation();

/**
 * A tile in a wrapper: the wrapper takes the grid slot, wiggle and drag;
 * the edit-mode badges sit on its corners (outside the clipped tile).
 */
export function TileView({ tile, editing, audio, onRun, dragOffset, isDropTarget, handlers = {}, onEdit, onDelete }: Props) {
  const [flash, setFlash] = useState<'ok' | 'err' | null>(null);
  const def = actionDef(tile.action?.type);

  const wrapStyle = {
    gridColumn: `span ${tile.w}`,
    gridRow: `span ${tile.h}`,
    transform: dragOffset ? `translate(${dragOffset.x}px, ${dragOffset.y}px) scale(1.05)` : undefined,
    zIndex: dragOffset ? 10 : undefined,
    ...(editing ? wiggleStyle(tile.id, tile.w, tile.h) : {}),
  } as React.CSSProperties;

  const wrapClasses = ['tile-wrap', editing ? 'wiggle' : '', dragOffset ? 'tile-dragging' : '', isDropTarget ? 'tile-drop' : '']
    .filter(Boolean)
    .join(' ');

  const classes = ['tile', tile.w === 2 || tile.h === 2 ? 'tile-big' : '', editing ? 'tile-editing' : '', flash ? `tile-${flash}` : '']
    .filter(Boolean)
    .join(' ');
  const style = { '--c': tile.color, '--active': tile.activeColor } as React.CSSProperties;
  const name = tile.label || def?.label || 'Button';

  let body;
  if (tile.kind === 'slider') {
    body = <SliderTile tile={tile} style={style} className={`${classes} tile-slider`} editing={editing} audio={audio} onRun={onRun} />;
  } else {
    const active = !!(audio && def?.active?.(audio));
    const press = async () => {
      if (editing || !tile.action) return;
      const ok = await onRun(tile.action);
      setFlash(ok ? 'ok' : 'err');
      window.setTimeout(() => setFlash(null), 450);
    };
    body = (
      <button className={`${classes}${active ? ' tile-active' : ''}`} style={style} onClick={press} aria-label={name}>
        <TileIcon tile={tile} fallbackLabel={def?.label} />
      </button>
    );
  }

  return (
    <div className={wrapClasses} style={wrapStyle} data-tile-id={tile.id} {...handlers}>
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

/**
 * Volume slider: the whole tile is the track. Touching anywhere jumps there and
 * dragging follows the finger (like a video timeline).
 */
function SliderTile({
  tile,
  style,
  className,
  editing,
  audio,
  onRun,
}: {
  tile: Tile;
  style: React.CSSProperties;
  className: string;
  editing: boolean;
  audio: AudioState | null;
  onRun: (action: Action, silent?: boolean) => Promise<boolean>;
}) {
  // While dragging, the local value wins; afterwards the server state again.
  const [local, setLocal] = useState<number | null>(null);
  const dragging = useRef(false);
  const lastSent = useRef(0);
  const trailing = useRef<number | undefined>(undefined);
  const release = useRef<number | undefined>(undefined);
  const value = local ?? audio?.volume ?? 0;

  function send(v: number) {
    window.clearTimeout(trailing.current);
    const wait = SEND_INTERVAL_MS - (Date.now() - lastSent.current);
    const fire = () => {
      lastSent.current = Date.now();
      onRun({ type: 'audio.volume_set', value: v }, true);
    };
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

  function fromPointer(e: React.PointerEvent<HTMLDivElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    change(Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * 100));
  }

  const pointer = editing
    ? {}
    : {
        onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            /* pointer already gone */
          }
          dragging.current = true;
          fromPointer(e);
        },
        onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
          if (dragging.current) fromPointer(e);
        },
        onPointerUp: () => {
          dragging.current = false;
        },
        onPointerCancel: () => {
          dragging.current = false;
        },
      };

  return (
    <div
      className={className}
      style={style}
      role="slider"
      aria-label={tile.label || 'Volume'}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
      tabIndex={editing ? -1 : 0}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') change(Math.min(100, value + 2));
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') change(Math.max(0, value - 2));
      }}
    >
      <div className="slider-track" {...pointer}>
        <div className="slider-fill" style={{ width: `${value}%` }} />
        <span className="slider-icon">{audio?.muted ? '🔇' : tile.icon}</span>
        <span className="slider-value">{Math.round(value)}%</span>
      </div>
    </div>
  );
}

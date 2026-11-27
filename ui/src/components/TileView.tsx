import { useRef, useState } from 'react';
import { actionDef } from '../actions';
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

const VOLUME_BADGE = new Set(['audio.volume_up', 'audio.volume_down', 'audio.mute_toggle']);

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
  } as React.CSSProperties;

  const wrapClasses = ['tile-wrap', editing ? 'wiggle' : '', dragOffset ? 'tile-dragging' : '', isDropTarget ? 'tile-drop' : '']
    .filter(Boolean)
    .join(' ');

  const classes = [
    'tile',
    tile.label ? '' : 'tile-nolabel',
    tile.w === 2 || tile.h === 2 ? 'tile-big' : '',
    editing ? 'tile-editing' : '',
    flash ? `tile-${flash}` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const style = { '--c': tile.color } as React.CSSProperties;

  let body;
  if (tile.kind === 'slider') {
    body = <SliderTile tile={tile} style={style} className={`${classes} tile-slider`} editing={editing} audio={audio} onRun={onRun} />;
  } else {
    const active = !!(audio && def?.active?.(audio));
    const badge = audio && tile.action && VOLUME_BADGE.has(tile.action.type) ? (audio.muted ? 'muted' : `${audio.volume}%`) : null;
    const press = async () => {
      if (editing || !tile.action) return;
      const ok = await onRun(tile.action);
      setFlash(ok ? 'ok' : 'err');
      window.setTimeout(() => setFlash(null), 450);
    };
    body = (
      <button className={`${classes}${active ? ' tile-active' : ''}`} style={style} onClick={press}>
        {badge && <span className="tile-badge">{badge}</span>}
        <TileIcon tile={tile} fallbackLabel={def?.label} />
        {tile.label && <span className="tile-label">{tile.label}</span>}
      </button>
    );
  }

  return (
    <div className={wrapClasses} style={wrapStyle} data-tile-id={tile.id} {...handlers}>
      {body}
      {editing && onDelete && (
        <button className="corner-btn corner-delete" onPointerDown={stopPointer} onClick={onDelete} aria-label="Delete button">
          <CloseIcon size={14} />
        </button>
      )}
      {editing && onEdit && (
        <button className="corner-btn corner-edit" onPointerDown={stopPointer} onClick={onEdit} aria-label="Edit button">
          <PencilIcon size={14} />
        </button>
      )}
    </div>
  );
}

const SEND_INTERVAL_MS = 80;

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
    window.clearTimeout(release.current);
    setLocal(v);
    send(v);
    release.current = window.setTimeout(() => setLocal(null), 1500);
  }

  return (
    <div className={className} style={style}>
      <div className="slider-head">
        <span className="slider-icon">{audio?.muted ? '🔇' : tile.icon}</span>
        <span className="tile-label">{tile.label}</span>
        <span className="slider-value">{Math.round(value)}%</span>
      </div>
      <input
        type="range"
        className="range"
        min={0}
        max={100}
        step={1}
        value={value}
        disabled={editing}
        style={{ '--pct': `${value}%` } as React.CSSProperties}
        onChange={(e) => change(Number(e.target.value))}
      />
    </div>
  );
}

import { useRef, useState } from 'react';
import { portraitColumns } from '../layout';
import type { Action, AudioState, Page, Tile } from '../types';
import { TileView } from './TileView';

interface Drag {
  id: string;
  x0: number;
  y0: number;
  dx: number;
  dy: number;
  moved: boolean;
  over: string | null;
}

const DRAG_THRESHOLD_PX = 10;
const LONG_PRESS_MS = 500;
/** The click that ends a long press must not also trigger the button. */
const SWALLOW_CLICK_MS = 800;

interface Props {
  page: Page;
  editing: boolean;
  audio: AudioState | null;
  onRun: (action: Action, silent?: boolean) => Promise<boolean>;
  onEditTile: (tile: Tile) => void;
  onAddTile: () => void;
  onMoveTile: (fromId: string, toId: string) => void;
  onDeleteTile: (tile: Tile) => void;
  /** Long press anywhere on the page enters edit mode. */
  onLongPress: () => void;
}

/** Tile grid of a page. Long press = edit mode. In edit mode: tap = editor, drag = reorder. */
export function GridPage({ page, editing, audio, onRun, onEditTile, onAddTile, onMoveTile, onDeleteTile, onLongPress }: Props) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const press = useRef<{ x: number; y: number; timer: number } | null>(null);
  const longPressAt = useRef(0);

  const cancelPress = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  };

  const longPressHandlers = editing
    ? {}
    : {
        onPointerDown: (e: React.PointerEvent) => {
          // Holding the volume slider still must not switch modes.
          if ((e.target as HTMLElement).closest('input, .slider-track') || e.button > 0) return;
          cancelPress();
          const timer = window.setTimeout(() => {
            press.current = null;
            longPressAt.current = Date.now();
            navigator.vibrate?.(15);
            onLongPress();
          }, LONG_PRESS_MS);
          press.current = { x: e.clientX, y: e.clientY, timer };
        },
        onPointerMove: (e: React.PointerEvent) => {
          const p = press.current;
          if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > DRAG_THRESHOLD_PX) cancelPress();
        },
        onPointerUp: cancelPress,
        onPointerCancel: cancelPress,
        onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
      };

  const dragHandlers = (tile: Tile) =>
    editing
      ? {
          onPointerDown: (e: React.PointerEvent) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            dragRef.current = { id: tile.id, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, moved: false, over: null };
          },
          onPointerMove: (e: React.PointerEvent) => {
            const d = dragRef.current;
            if (!d) return;
            const dx = e.clientX - d.x0;
            const dy = e.clientY - d.y0;
            if (!d.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
            // The dragged tile itself is under the finger, so check all layers.
            const over =
              document
                .elementsFromPoint(e.clientX, e.clientY)
                .map((el) => el.closest('[data-tile-id]'))
                .find((el) => el && el.getAttribute('data-tile-id') !== d.id)
                ?.getAttribute('data-tile-id') ?? null;
            dragRef.current = { ...d, dx, dy, moved: true, over };
            setDrag(dragRef.current);
          },
          onPointerUp: () => {
            const d = dragRef.current;
            dragRef.current = null;
            setDrag(null);
            if (!d) return;
            if (!d.moved) onEditTile(tile);
            else if (d.over) onMoveTile(d.id, d.over);
          },
          onPointerCancel: () => {
            dragRef.current = null;
            setDrag(null);
          },
        }
      : {};

  return (
    <div
      className="grid-wrap"
      {...longPressHandlers}
      onClickCapture={(e) => {
        if (Date.now() - longPressAt.current < SWALLOW_CLICK_MS) {
          longPressAt.current = 0;
          e.stopPropagation();
          e.preventDefault();
        }
      }}
    >
      <div className="grid" style={{ '--cols': page.columns, '--cols-portrait': portraitColumns(page) } as React.CSSProperties}>
        {page.tiles.map((tile) => (
          <TileView
            key={tile.id}
            tile={tile}
            editing={editing}
            audio={audio}
            onRun={onRun}
            dragOffset={drag?.id === tile.id ? { x: drag.dx, y: drag.dy } : null}
            isDropTarget={drag?.over === tile.id}
            handlers={dragHandlers(tile)}
            onEdit={() => onEditTile(tile)}
            onDelete={() => onDeleteTile(tile)}
          />
        ))}
        {editing && (
          <button className="tile tile-add" onClick={onAddTile} aria-label="Add tile">
            ＋
          </button>
        )}
      </div>
      {!editing && page.tiles.length === 0 && (
        <p className="empty-hint muted">Empty page. Press and hold to add buttons.</p>
      )}
    </div>
  );
}

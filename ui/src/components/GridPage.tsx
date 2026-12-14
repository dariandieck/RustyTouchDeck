import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { haptic } from '../haptic';
import { portraitColumns } from '../layout';
import type { Action, DeckState, Page, Tile } from '../types';
import { TileView } from './TileView';

interface Drag {
  id: string;
  x0: number;
  y0: number;
  dx: number;
  dy: number;
  lifted: boolean;
  over: string | null;
}

const MOVE_TOLERANCE_PX = 8;
/** Edit mode: a tile is lifted only after resting this long; quicker moves are page swipes. */
const LIFT_MS = 300;

interface Props {
  page: Page;
  editing: boolean;
  state: DeckState | null;
  /** Gap as fraction of the tile size (Layout.spacing / 100). */
  spacing: number;
  /** Tiles centered vertically (Layout.center). */
  center: boolean;
  onRun: (action: Action, silent?: boolean) => Promise<boolean>;
  onEditTile: (tile: Tile) => void;
  onAddTile: () => void;
  onMoveTile: (fromId: string, toId: string) => void;
  onDeleteTile: (tile: Tile) => void;
}

/**
 * Same placement as CSS grid with `grid-auto-flow: dense`, limited to `rows`:
 * returns the tiles that fit and whether a free cell is left for the add button.
 */
function pack(tiles: Tile[], cols: number, rows: number) {
  const used = Array.from({ length: rows }, () => new Array<boolean>(cols).fill(false));
  const fits = (r: number, c: number, w: number, h: number) => {
    if (r + h > rows || c + w > cols) return false;
    for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) if (used[y][x]) return false;
    return true;
  };
  const visible: { tile: Tile; w: number; h: number }[] = [];
  let bottom = 0;
  for (const tile of tiles) {
    const w = Math.min(tile.w, cols);
    const h = Math.min(tile.h, rows);
    let placed = false;
    for (let r = 0; r < rows && !placed; r++) {
      for (let c = 0; c < cols && !placed; c++) {
        if (!fits(r, c, w, h)) continue;
        for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) used[y][x] = true;
        bottom = Math.max(bottom, r + h);
        placed = true;
      }
    }
    if (placed) visible.push({ tile, w, h });
  }
  return { visible, hasRoom: used.some((row) => row.includes(false)), used: bottom, roomInUsed: used.slice(0, bottom).some((row) => row.includes(false)) };
}

/** Rows all tiles of a page take with this many columns. */
function rowsNeeded(tiles: Tile[], cols: number) {
  const { visible, used } = pack(tiles, cols, tiles.reduce((n, t) => n + t.h, 0));
  return visible.length ? used : 0;
}

/**
 * Tiles may shrink to this share of their width-based size when that fits more rows
 * (wide pages in landscape are short).
 */
const MIN_CELL_SCALE = 1.0;

/**
 * Rows that fit into the page height: the page never scrolls. Cells are as wide as the
 * columns allow; when that hides rows, they shrink (down to MIN_CELL_SCALE) to fit more.
 * `cell` is set only when shrunk, otherwise CSS derives it from the width; `unit` is the
 * cell size in use either way.
 */
function useGridSize(page: Page, spacing: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ cols: number; rows: number; cell?: number; unit: number; height: number; middle: number }>({
    cols: page.columns,
    rows: 0,
    unit: 0,
    height: 0,
    middle: 0,
  });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const portrait = window.matchMedia('(orientation: portrait)').matches;
      const cols = portrait ? portraitColumns(page) : page.columns;
      const { width, height, top } = el.getBoundingClientRect();
      if (width === 0) return;
      // Middle of the screen relative to this box. Not of the page: only in portrait does the
      // safe area on top make up for the page dots bar at the bottom.
      const screen = el.closest('.deck')?.getBoundingClientRect();
      const middle = screen ? screen.top + screen.height / 2 - top : height / 2;
      const rowsFor = (cell: number) => Math.max(1, Math.floor((height + cell * spacing + 0.5) / (cell * (1 + spacing))));
      // Same formula as --cell in styles.css.
      const full = width / (cols + (cols - 1) * spacing);
      const rows = rowsFor(full);
      for (let r = Math.min(rowsNeeded(page.tiles, cols), rowsFor(full * MIN_CELL_SCALE)); r > rows; r--) {
        const cell = height / (r + (r - 1) * spacing);
        if (cell >= full * MIN_CELL_SCALE) return setSize({ cols, rows: r, cell, unit: cell, height, middle });
      }
      setSize({ cols, rows, unit: full, height, middle });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [page, spacing]);
  return { ref, ...size };
}

/** Tile grid of a page. In edit mode: tap = editor, rest briefly then drag = reorder. */
/**
 * Skips rendering when only the deck's other state changed, above all the page index at the
 * end of every swipe, which re-rendered every tile of every page right when the next swipe
 * may start. The edit callbacks are new closures on every deck render but only call stable
 * functions with this page's id, so they are left out of the comparison.
 */
export const GridPage = memo(
  GridPageView,
  (a, b) => a.page === b.page && a.editing === b.editing && a.state === b.state && a.spacing === b.spacing && a.center === b.center && a.onRun === b.onRun,
);

function GridPageView({ page, editing, state, spacing, center, onRun, onEditTile, onAddTile, onMoveTile, onDeleteTile }: Props) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const liftTimer = useRef(0);
  const grid = useGridSize(page, spacing);
  const { visible, hasRoom, used, roomInUsed } = useMemo(
    () => (grid.rows ? pack(page.tiles, grid.cols, grid.rows) : { visible: [], hasRoom: false, used: 0, roomInUsed: false }),
    [page.tiles, grid.cols, grid.rows],
  );
  const hidden = page.tiles.length - visible.length;
  // Centered on the screen middle by the rows the tiles take, so edit mode doesn't move them.
  // The edge spacing stays a minimum: tiles never leave this box, and when the edit-mode "+"
  // needs an extra row that would be cut off, they move up just enough.
  const rowsHeight = (n: number) => grid.unit * (n + (n - 1) * spacing);
  const plusRow = editing && hasRoom && !roomInUsed;
  const centerOffset =
    center && used ? Math.max(0, Math.min(grid.middle - rowsHeight(used) / 2, grid.height - rowsHeight(used + (plusRow ? 1 : 0)))) : 0;

  const endDrag = () => {
    window.clearTimeout(liftTimer.current);
    dragRef.current = null;
    setDrag(null);
  };

  const dragHandlers = (tile: Tile) =>
    editing
      ? {
          onPointerDown: (e: React.PointerEvent) => {
            if (e.button > 0) return;
            const el = e.currentTarget;
            const id = e.pointerId;
            dragRef.current = { id: tile.id, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, lifted: false, over: null };
            liftTimer.current = window.setTimeout(() => {
              const d = dragRef.current;
              if (!d) return;
              try {
                el.setPointerCapture(id);
              } catch {
                /* pointer already gone */
              }
              haptic();
              dragRef.current = { ...d, lifted: true };
              setDrag(dragRef.current);
            }, LIFT_MS);
          },
          onPointerMove: (e: React.PointerEvent) => {
            const d = dragRef.current;
            if (!d) return;
            const dx = e.clientX - d.x0;
            const dy = e.clientY - d.y0;
            if (!d.lifted) {
              // Moved before the tile was lifted: it's a page swipe, not a drag.
              if (Math.hypot(dx, dy) > MOVE_TOLERANCE_PX) endDrag();
              return;
            }
            // A lifted tile owns the gesture; the pager must not swipe.
            e.stopPropagation();
            // The dragged tile itself is under the finger, so check all layers.
            const over =
              document
                .elementsFromPoint(e.clientX, e.clientY)
                .map((el) => el.closest('[data-tile-id]'))
                .find((el) => el && el.getAttribute('data-tile-id') !== d.id)
                ?.getAttribute('data-tile-id') ?? null;
            dragRef.current = { ...d, dx, dy, over };
            setDrag(dragRef.current);
          },
          onPointerUp: () => {
            const d = dragRef.current;
            endDrag();
            if (!d) return;
            if (!d.lifted) onEditTile(tile);
            else if (d.over) onMoveTile(d.id, d.over);
          },
          onPointerCancel: endDrag,
        }
      : {};

  // Android fires contextmenu on a touch long press too, which must stay the edit-mode gesture.
  const pointerType = useRef('');
  const rightClickEdit = (tile: Tile) => ({
    onPointerDownCapture: (e: React.PointerEvent) => {
      pointerType.current = e.pointerType;
    },
    onContextMenu: (e: React.MouseEvent) => {
      if (pointerType.current !== 'mouse') return;
      e.preventDefault();
      onEditTile(tile);
    },
  });

  return (
    <div className="grid-wrap" ref={grid.ref}>
      <div
        className="grid"
        style={
          {
            '--cols': page.columns,
            '--cols-portrait': portraitColumns(page),
            marginTop: centerOffset || undefined,
            ...(grid.cell && { '--cell': `${grid.cell}px`, width: grid.cell * (grid.cols + (grid.cols - 1) * spacing), marginInline: 'auto' }),
          } as React.CSSProperties
        }
      >
        {visible.map(({ tile, w, h }) => (
          <TileView
            key={tile.id}
            tile={tile}
            span={{ w, h }}
            editing={editing}
            state={state}
            onRun={onRun}
            dragOffset={drag?.id === tile.id && drag.lifted ? { x: drag.dx, y: drag.dy } : null}
            isDropTarget={drag?.over === tile.id}
            handlers={{ ...dragHandlers(tile), ...rightClickEdit(tile) }}
            onEdit={() => onEditTile(tile)}
            onDelete={() => onDeleteTile(tile)}
          />
        ))}
        {editing && hasRoom && (
          <button className="tile tile-add" onClick={onAddTile} aria-label="Add tile">
            ＋
          </button>
        )}
      </div>
      {editing && hidden > 0 && (
        <p className="grid-notice">
          {hidden} {hidden === 1 ? 'button doesn’t' : 'buttons don’t'} fit in this orientation
        </p>
      )}
      {!editing && page.tiles.length === 0 && <p className="empty-hint muted">Empty page.</p>}
    </div>
  );
}

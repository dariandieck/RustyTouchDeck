import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { haptic } from '../haptic';
import { usePager } from '../pager';
import { DEFAULT_EDGE, DEFAULT_SPACING, MIN_BRIGHTNESS, defaultLayout, isLayout, makePage, makeTile, uid } from '../layout';
import type { Action, AudioState, Catalog, Layout, Page, Tile } from '../types';
import { ClipboardPage } from './ClipboardPage';
import { GridPage } from './GridPage';
import { PageEditor } from './PageEditor';
import { GlobalSheet } from './GlobalSheet';
import { LayoutSheet } from './LayoutSheet';
import { TileEditor } from './TileEditor';
import { PageIcon } from './Icons';
import { MainMenu } from './MainMenu';

const PAGE_KEY = 'rtd.page';
const LONG_PRESS_MS = 500;
const LONG_PRESS_IGNORE = 'input, textarea, select, .slider-track, .grab-range, .sheet-backdrop, .menu-wrap';
const STATE_POLL_MS = 4000;
const SAVE_DELAY_MS = 400;

type Toast = { id: number; text: string; kind: 'error' | 'info' };

const DOT_SPACING = 18;
const PILL_WIDTH = 16;

/**
 * Page indicator follows the scroll position continuously ("worm"): the leading edge
 * runs ahead in the first half of a swipe, the trailing edge catches up in the second.
 */
function movePill(el: HTMLElement | null, pos: number) {
  if (!el) return;
  const i = Math.floor(pos);
  const f = pos - i;
  const lead = i + Math.min(1, f * 2);
  const trail = i + Math.max(0, f * 2 - 1);
  el.style.transform = `translateX(${trail * DOT_SPACING + (DOT_SPACING - PILL_WIDTH) / 2}px)`;
  el.style.width = `${(lead - trail) * DOT_SPACING + PILL_WIDTH}px`;
}

const BRIGHTNESS_KEY = 'rtd.brightness';

/** Brightness is per device (phone vs. tablet), so it lives in localStorage, not in the layout. */
function readBrightness(): number {
  try {
    const v = Number(localStorage.getItem(BRIGHTNESS_KEY));
    return v >= MIN_BRIGHTNESS && v <= 100 ? v : 100;
  } catch {
    return 100;
  }
}

function readStoredPage(): number {
  try {
    return Number(localStorage.getItem(PAGE_KEY)) || 0;
  } catch {
    return 0;
  }
}

export function Deck({ onLogout }: { onLogout: () => void }) {
  const [layout, setLayout] = useState<Layout | null>(null);
  const [editing, setEditing] = useState(false);
  const [pageIdx, setPageIdx] = useState(0);
  const [audio, setAudio] = useState<AudioState | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [tileEdit, setTileEdit] = useState<{ pageId: string; tile: Tile; isNew: boolean } | null>(null);
  const [pageEdit, setPageEdit] = useState<Page | null>(null);
  const [layoutOpen, setLayoutOpen] = useState(false);
  const [globalOpen, setGlobalOpen] = useState(false);
  const [brightness, setBrightness] = useState(readBrightness);
  const [toast, setToast] = useState<Toast | null>(null);

  const pillRef = useRef<HTMLSpanElement>(null);
  const pageIdxRef = useRef(0);
  const saveTimer = useRef<number | undefined>(undefined);

  const notify = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    const id = Date.now();
    setToast({ id, text, kind });
    window.setTimeout(() => setToast((t) => (t?.id === id ? null : t)), 2800);
  }, []);

  const goTo = useCallback((i: number) => {
    pageIdxRef.current = i;
    setPageIdx(i);
    try {
      localStorage.setItem(PAGE_KEY, String(i));
    } catch {
      /* private mode */
    }
  }, []);

  // --- Load & save ---------------------------------------------------------------------
  useEffect(() => {
    api
      .layout()
      .then((l) => {
        if (isLayout(l)) return l;
        const fresh = defaultLayout();
        api.saveLayout(fresh).catch(() => {});
        return fresh;
      })
      .then((l) => {
        setLayout(l);
        const start = Math.min(readStoredPage(), l.pages.length - 1);
        goTo(Math.max(0, start));
      })
      .catch((e) => notify(`Could not load layout: ${e.message}`, 'error'));
    api.catalog().then(setCatalog).catch(() => {});
  }, [goTo, notify]);

  const update = useCallback(
    (fn: (l: Layout) => Layout) => {
      setLayout((prev) => {
        if (!prev) return prev;
        const next = fn(prev);
        window.clearTimeout(saveTimer.current);
        saveTimer.current = window.setTimeout(() => {
          api.saveLayout(next).catch((e) => notify(`Saving failed: ${e.message}`, 'error'));
        }, SAVE_DELAY_MS);
        return next;
      });
    },
    [notify],
  );

  // --- Audio state (for volume display, mute/mic tiles) --------------------------------
  useEffect(() => {
    const tick = () => {
      if (!document.hidden) api.state().then(setAudio).catch(() => {});
    };
    tick();
    const timer = window.setInterval(tick, STATE_POLL_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  const run = useCallback(
    async (action: Action, silent = false): Promise<boolean> => {
      if (!silent) haptic(8);
      try {
        const res = await api.action(action);
        if (res.state) setAudio(res.state);
        return true;
      } catch (e) {
        if (!silent) notify(e instanceof Error ? e.message : 'Error', 'error');
        return false;
      }
    },
    [notify],
  );

  function changeBrightness(v: number) {
    setBrightness(v);
    try {
      localStorage.setItem(BRIGHTNESS_KEY, String(v));
    } catch {
      /* private mode */
    }
  }

  // --- Page switching by swipe ---------------------------------------------------------
  const pager = usePager({
    count: layout?.pages.length ?? 1,
    index: pageIdx,
    onIndex: goTo,
    onProgress: (pos) => movePill(pillRef.current, pos),
  });

  // --- Editing -------------------------------------------------------------------------
  const startEditing = useCallback(() => {
    api.catalog().then(setCatalog).catch(() => {});
    setEditing(true);
  }, []);

  function saveTile(sourcePageId: string, tile: Tile, targetPageId: string) {
    update((l) => ({
      ...l,
      pages: l.pages.map((p) => {
        let tiles = p.tiles;
        if (p.id === sourcePageId && sourcePageId !== targetPageId) tiles = tiles.filter((t) => t.id !== tile.id);
        if (p.id === targetPageId) {
          tiles = tiles.some((t) => t.id === tile.id) ? tiles.map((t) => (t.id === tile.id ? tile : t)) : [...tiles, tile];
        }
        return tiles === p.tiles ? p : { ...p, tiles };
      }),
    }));
  }

  function deleteTile(pageId: string, tileId: string) {
    update((l) => ({
      ...l,
      pages: l.pages.map((p) => (p.id === pageId ? { ...p, tiles: p.tiles.filter((t) => t.id !== tileId) } : p)),
    }));
  }

  function moveTile(pageId: string, fromId: string, toId: string) {
    update((l) => ({
      ...l,
      pages: l.pages.map((p) => {
        if (p.id !== pageId) return p;
        const tiles = [...p.tiles];
        const from = tiles.findIndex((t) => t.id === fromId);
        const to = tiles.findIndex((t) => t.id === toId);
        if (from < 0 || to < 0) return p;
        const [moved] = tiles.splice(from, 1);
        tiles.splice(to, 0, moved);
        return { ...p, tiles };
      }),
    }));
  }

  function addPage() {
    const page = makePage(`Page ${(layout?.pages.length ?? 0) + 1}`);
    update((l) => ({ ...l, pages: [...l.pages, page] }));
    setTimeout(() => goTo(layout?.pages.length ?? 0), 50);
  }

  function savePage(page: Page) {
    update((l) => ({ ...l, pages: l.pages.map((p) => (p.id === page.id ? page : p)) }));
  }

  function deletePage(id: string) {
    update((l) => (l.pages.length > 1 ? { ...l, pages: l.pages.filter((p) => p.id !== id) } : l));
  }

  function shiftPage(id: string, dir: -1 | 1) {
    const i = layout?.pages.findIndex((p) => p.id === id) ?? -1;
    const j = i + dir;
    if (!layout || i < 0 || j < 0 || j >= layout.pages.length) return;
    update((l) => {
      const pages = [...l.pages];
      [pages[i], pages[j]] = [pages[j], pages[i]];
      return { ...l, pages };
    });
    setTimeout(() => goTo(j), 50);
  }

  // --- Long press anywhere (tiles, background, edges, page dots) enters edit mode -------
  const press = useRef<{ x: number; y: number; timer: number } | null>(null);
  const longPressAt = useRef(0);
  const cancelPress = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  };
  const longPress = editing
    ? {}
    : {
        onPointerDown: (e: React.PointerEvent) => {
          // Not on controls that use holding themselves (sliders, text fields, menus).
          if (e.button > 0 || (e.target as Element).closest(LONG_PRESS_IGNORE)) return;
          cancelPress();
          const timer = window.setTimeout(() => {
            press.current = null;
            longPressAt.current = Date.now();
            haptic(15);
            startEditing();
          }, LONG_PRESS_MS);
          press.current = { x: e.clientX, y: e.clientY, timer };
        },
        onPointerMove: (e: React.PointerEvent) => {
          const p = press.current;
          if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) cancelPress();
        },
        onPointerUp: cancelPress,
        onPointerCancel: cancelPress,
        onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
      };
  // Always attached (edit mode is already on when it fires): the click that ends a long
  // press must neither press the button underneath nor end edit mode again.
  const swallowLongPressClick = (e: React.MouseEvent) => {
    if (Date.now() - longPressAt.current < 800) {
      longPressAt.current = 0;
      e.stopPropagation();
      e.preventDefault();
    }
  };

  /** In edit mode, a tap on empty space (not on a tile or control) ends it. */
  function leaveEditOnBackground(e: React.MouseEvent) {
    if (!editing) return;
    const target = e.target as Element;
    if (!target.closest('button, input, select, textarea, a, .tile-wrap, .sheet-backdrop, .menu-wrap')) setEditing(false);
  }

  async function logout() {
    if (!confirm('Sign out on this device?')) return;
    await api.logout().catch(() => {});
    onLogout();
  }

  if (!layout) return <div className="center muted">Loading layout …</div>;
  const current = layout.pages[Math.min(pageIdx, layout.pages.length - 1)];

  return (
    <div className={`deck${editing ? ' editing' : ''}`} onClick={leaveEditOnBackground} onClickCapture={swallowLongPressClick} {...longPress} style={{ '--edge': `${layout.edge ?? DEFAULT_EDGE}px`, '--spacing': (layout.spacing ?? DEFAULT_SPACING) / 100 } as React.CSSProperties}>
      <main className="pages" {...pager.handlers}>
        <div className="pages-track" ref={pager.trackRef}>
        {layout.pages.map((page, i) => (
          <section className="page" key={page.id}>
            {page.kind === 'clipboard' ? (
              <ClipboardPage active={i === pageIdx} onRun={run} notify={notify} />
            ) : (
              <GridPage
                page={page}
                editing={editing}
                audio={audio}
                spacing={(layout.spacing ?? DEFAULT_SPACING) / 100}
                onRun={run}
                onEditTile={(tile) => setTileEdit({ pageId: page.id, tile, isNew: false })}
                onAddTile={() => setTileEdit({ pageId: page.id, tile: makeTile(undefined), isNew: true })}
                onDeleteTile={(tile) => confirm(`Delete “${tile.label || 'button'}”?`) && deleteTile(page.id, tile.id)}
                onMoveTile={(from, to) => moveTile(page.id, from, to)}
              />
            )}
          </section>
        ))}
        </div>
      </main>

      {/* Fixed height in both modes, so entering edit mode doesn't move the tiles. */}
      <footer className="bottombar">
        <div className="bar-side">
          {editing && current && (
            <button className="icon-btn" onClick={() => setPageEdit(current)} aria-label={`Current page: ${current.name}`}>
              <PageIcon />
            </button>
          )}
        </div>
        <nav className="dots" style={{ '--dot-count': layout.pages.length } as React.CSSProperties}>
          {layout.pages.map((p, i) => (
            <button key={p.id} className="dot" onClick={() => goTo(i)} aria-label={p.name} aria-current={i === pageIdx} />
          ))}
          <span className="dot-pill" ref={(el) => { pillRef.current = el; movePill(el, pageIdxRef.current); }} />
        </nav>
        <div className="bar-side right">
          {editing && current && (
            <MainMenu onNewPage={addPage} onGlobal={() => setGlobalOpen(true)} onLayout={() => setLayoutOpen(true)} onLogout={logout} notify={notify} />
          )}
        </div>
      </footer>

      {tileEdit && (
        <TileEditor
          tile={tileEdit.tile}
          isNew={tileEdit.isNew}
          pageId={tileEdit.pageId}
          pages={layout.pages}
          catalog={catalog}
          onSave={(tile, target) => {
            saveTile(tileEdit.pageId, tile, target);
            setTileEdit(null);
          }}
          onDelete={() => {
            deleteTile(tileEdit.pageId, tileEdit.tile.id);
            setTileEdit(null);
          }}
          onDuplicate={(tile) => {
            saveTile(tileEdit.pageId, { ...tile, id: uid() }, tileEdit.pageId);
            setTileEdit(null);
          }}
          onTest={(action) => run(action)}
          onClose={() => setTileEdit(null)}
        />
      )}

      {pageEdit && (
        <PageEditor
          page={pageEdit}
          canDelete={layout.pages.length > 1}
          onSave={(p) => {
            savePage(p);
            setPageEdit(null);
          }}
          onDelete={() => {
            deletePage(pageEdit.id);
            setPageEdit(null);
          }}
          onShift={(dir) => shiftPage(pageEdit.id, dir)}
          position={layout.pages.findIndex((p) => p.id === pageEdit.id) + 1}
          total={layout.pages.length}
          onClose={() => setPageEdit(null)}
        />
      )}

      {globalOpen && (
        <GlobalSheet
          edge={layout.edge ?? DEFAULT_EDGE}
          spacing={layout.spacing ?? DEFAULT_SPACING}
          brightness={brightness}
          onBrightness={changeBrightness}
          onChange={(patch) => update((l) => ({ ...l, ...patch }))}
          onClose={() => setGlobalOpen(false)}
        />
      )}

      {layoutOpen && (
        <LayoutSheet
          layout={layout}
          onImport={(l) => update(() => l)}
          onReset={() => update(() => defaultLayout())}
          onClose={() => setLayoutOpen(false)}
        />
      )}

      {brightness < 100 && <div className="dimmer" style={{ opacity: 1 - brightness / 100 }} />}

      {toast && (
        <div key={toast.id} className={`toast ${toast.kind}`}>
          {toast.text}
        </div>
      )}
    </div>
  );
}

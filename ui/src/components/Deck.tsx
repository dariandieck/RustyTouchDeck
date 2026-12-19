import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isScreenAction } from '../actions';
import { api, askPassword } from '../api';
import { liveSources } from '../appInfo';
import { haptic } from '../haptic';
import { LOCAL_IMAGE, imageName, storeImageFromUrl, toDataUrl } from '../image';
import { ImageRepairContext } from '../imageRepair';
import { usePager } from '../pager';
import { useWakeLock, wakeLockSupported } from '../wakeLock';
import { DEFAULT_EDGE, DEFAULT_LAYOUT, DEFAULT_SPACING, MIN_BRIGHTNESS, defaultLayout, isLayout, makePage, makeTile, uid, withoutName } from '../layout';
import type { Action, AudioState, Catalog, DeckState, Layout, Page, Tile } from '../types';
import { ClipboardPage } from './ClipboardPage';
import { MixerPage, MixerRowEditor, type RowEdit } from './MixerPage';
import { GridPage } from './GridPage';
import { PageEditor } from './PageEditor';
import { GlobalSheet } from './GlobalSheet';
import { LayoutsSheet } from './LayoutsSheet';
import { TileEditor } from './TileEditor';
import { PageIcon } from './Icons';
import { MainMenu } from './MainMenu';

const PAGE_KEY = 'rtd.page';
/** Which layout this device shows; every device picks its own. */
const LAYOUT_KEY = 'rtd.layout';
const LONG_PRESS_MS = 500;
/** A finger that moves further is swiping, not pressing. */
const TAP_TOLERANCE_PX = 10;
/** What a tap in edit mode presses (outside of sheets). */
const EDIT_CONTROL = 'button, .menu-backdrop, .mixer-row';
const LONG_PRESS_IGNORE = 'input, textarea, select, .slider-track, .mixer-track, .grab-range, .sheet-backdrop, .menu-wrap';
const STATE_POLL_MS = 4000;
const MEDIA_REFRESH_MS = 700;
/** Asks again this long after a sound should have ended, so its border goes off on time. */
const SOUND_END_SLACK_MS = 150;
const SAVE_DELAY_MS = 400;

type Toast = { id: number; text: string; kind: 'error' | 'info' };

const DOT_SPACING = 18;
/** Same sizes as .dot-pill in styles.css. */
const PILL_WIDTH = 16;
const PILL_HEIGHT = 7;

/**
 * Page indicator follows the scroll position continuously ("worm"): the leading edge
 * runs ahead in the first half of a swipe, the trailing edge catches up in the second.
 * It stretches by transforms only (round end + middle part scaled), since changing its
 * width made the browser redo layout and the layer every frame between two pages.
 */
function movePill(el: HTMLElement | null, pos: number) {
  if (!el) return;
  const i = Math.floor(pos);
  const f = pos - i;
  const lead = i + Math.min(1, f * 2);
  const trail = i + Math.max(0, f * 2 - 1);
  const stretch = (lead - trail) * DOT_SPACING;
  el.style.transform = `translateX(${trail * DOT_SPACING + (DOT_SPACING - PILL_WIDTH) / 2}px)`;
  const [middle, end] = el.children as HTMLCollectionOf<HTMLElement>;
  if (middle) middle.style.transform = `scaleX(${(PILL_WIDTH - PILL_HEIGHT + stretch) / (PILL_WIDTH - PILL_HEIGHT)})`;
  if (end) end.style.transform = `translateX(${stretch}px)`;
}

const BRIGHTNESS_KEY = 'rtd.brightness';
const AWAKE_KEY = 'rtd.keepAwake';

/** Keep the screen on: per device, on unless turned off. */
function readKeepAwake(): boolean {
  try {
    return localStorage.getItem(AWAKE_KEY) !== '0';
  } catch {
    return true;
  }
}

/** Brightness is per device (phone vs. tablet), so it lives in localStorage, not in the layout. */
function readBrightness(): number {
  try {
    const v = Number(localStorage.getItem(BRIGHTNESS_KEY));
    return v >= MIN_BRIGHTNESS && v <= 100 ? v : 100;
  } catch {
    return 100;
  }
}

function readStoredLayoutName(): string {
  try {
    return localStorage.getItem(LAYOUT_KEY) || DEFAULT_LAYOUT;
  } catch {
    return DEFAULT_LAYOUT;
  }
}

function storeLayoutName(name: string) {
  try {
    localStorage.setItem(LAYOUT_KEY, name);
  } catch {
    /* private mode */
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
  const [rowEdit, setRowEdit] = useState<(RowEdit & { pageId: string }) | null>(null);
  const [pageEdit, setPageEdit] = useState<Page | null>(null);
  const [layoutsOpen, setLayoutsOpen] = useState(false);
  const [layoutName, setLayoutName] = useState(DEFAULT_LAYOUT);
  const [globalOpen, setGlobalOpen] = useState(false);
  const [brightness, setBrightness] = useState(readBrightness);
  const [keepAwake, setKeepAwake] = useState(readKeepAwake);
  useWakeLock(keepAwake);
  const [toast, setToast] = useState<Toast | null>(null);

  const pillRef = useRef<HTMLSpanElement>(null);
  const pageIdxRef = useRef(0);
  // Stable, so it only places the pill when it mounts: on every render it would jump back
  // to the committed page while the pager is still moving to the next one.
  const attachPill = useCallback((el: HTMLSpanElement | null) => {
    pillRef.current = el;
    movePill(el, pageIdxRef.current);
  }, []);
  const saveTimer = useRef<number | undefined>(undefined);
  const layoutNameRef = useRef(DEFAULT_LAYOUT);
  /** Save waiting for the debounce; keeps its layout name so a switch can't misdirect it. */
  /** `quiet`: background repair only, which fails silently instead of asking for the password. */
  const pending = useRef<{ name: string; layout: Layout; quiet?: boolean } | null>(null);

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
  const flushSave = useCallback((): Promise<void> => {
    window.clearTimeout(saveTimer.current);
    const p = pending.current;
    pending.current = null;
    if (!p) return Promise.resolve();
    return api.saveLayout(p.name, p.layout, { quiet: p.quiet }).then(
      () => {},
      (e) => {
        if (!p.quiet) notify(`Saving failed: ${e.message}`, 'error');
      },
    );
  }, [notify]);

  const show = useCallback(
    (name: string, l: Layout, page: number) => {
      layoutNameRef.current = name;
      setLayoutName(name);
      storeLayoutName(name);
      setLayout(l);
      goTo(Math.max(0, Math.min(page, l.pages.length - 1)));
    },
    [goTo],
  );

  /** Shows a layout from the PC; the built-in one if the file of the default layout is broken. */
  const openLayout = useCallback(
    async (name: string, page = 0) => {
      flushSave();
      let l = await api.layout(name).catch(() => null);
      if (!isLayout(l)) {
        if (name !== DEFAULT_LAYOUT) {
          notify('Layout not found, showing the default layout', 'error');
          return openLayout(DEFAULT_LAYOUT);
        }
        l = defaultLayout();
        await api.saveLayout(name, l, { quiet: true }).catch(() => {});
      }
      show(name, withoutName(l), page);
    },
    [flushSave, notify, show],
  );

  useEffect(() => {
    openLayout(readStoredLayoutName(), readStoredPage()).catch((e) => notify(`Could not load layout: ${e.message}`, 'error'));
    api.catalog().then(setCatalog).catch(() => {});
  }, [openLayout, notify]);

  const update = useCallback(
    (fn: (l: Layout) => Layout, quiet = false) => {
      setLayout((prev) => {
        if (!prev) return prev;
        const next = fn(prev);
        pending.current = { name: layoutNameRef.current, layout: next, quiet: quiet && (pending.current?.quiet ?? true) };
        window.clearTimeout(saveTimer.current);
        saveTimer.current = window.setTimeout(flushSave, SAVE_DELAY_MS);
        return next;
      });
    },
    [flushSave],
  );

  // --- Missing images ---------------------------------------------------------------
  /** Web addresses already tried in this page load, so a dead link isn't retried in a loop. */
  const repairing = useRef(new Set<string>());
  const repairImage = useCallback(
    async (tile: Tile) => {
      const url = tile.imageUrl;
      if (!url || repairing.current.has(url)) return;
      repairing.current.add(url);
      try {
        const image = await storeImageFromUrl(url, { quiet: true });
        update(
          (l) => ({
            ...l,
            pages: l.pages.map((p) => ({
              ...p,
              tiles: p.tiles.map((t) => (t.imageUrl === url && t.image === tile.image ? { ...t, image } : t)),
            })),
          }),
          true,
        );
      } catch {
        // Stays the placeholder; the user can load the image again in the editor.
      }
    },
    [update],
  );

  /**
   * Puts images back on the PC that it lost (data folder deleted, new PC). This device may
   * still have them in its cache and uploads them under their name; otherwise the web
   * address is used, if known.
   */
  const restoreImages = useCallback(
    async (l: Layout) => {
      const tiles = l.pages.flatMap((p) => p.tiles);
      const used = new Set(tiles.map((t) => t.image).filter((p): p is string => !!p?.startsWith(LOCAL_IMAGE)));
      if (!used.size) return;
      const stored = await api.images().catch(() => null);
      if (!stored) return;
      for (const path of used) {
        const name = imageName(path);
        if (!name || stored.includes(name)) continue;
        try {
          const res = await fetch(path, { cache: 'force-cache', credentials: 'same-origin' });
          if (res.ok) {
            const { url } = await api.uploadImage(await toDataUrl(await res.blob()), name);
            // The same picture may already be on the PC under another name.
            if (url !== path) {
              update(
                (cur) => ({
                  ...cur,
                  pages: cur.pages.map((p) => ({ ...p, tiles: p.tiles.map((t) => (t.image === path ? { ...t, image: url } : t)) })),
                }),
                true,
              );
            }
            continue;
          }
        } catch {
          // Not cached here either.
        }
        const withUrl = tiles.find((t) => t.image === path && t.imageUrl);
        if (withUrl) repairImage(withUrl);
      }
    },
    [repairImage, update],
  );
  const imagesChecked = useRef<string | null>(null);
  useEffect(() => {
    if (!layout || imagesChecked.current === layoutName) return;
    imagesChecked.current = layoutName;
    restoreImages(layout);
  }, [layout, layoutName, restoreImages]);

  async function createLayout(name: string, copy: boolean) {
    if (!layout) return;
    flushSave();
    const fresh = copy ? structuredClone(layout) : defaultLayout();
    try {
      await api.createLayout(name, fresh);
      show(name, fresh, 0);
      notify(`Layout “${name}” created`);
    } catch (e) {
      notify(`Creating failed: ${e instanceof Error ? e.message : e}`, 'error');
    }
  }

  async function renameLayout(name: string) {
    // A waiting save would otherwise create the old file again.
    await flushSave();
    try {
      await api.renameLayout(layoutNameRef.current, name);
      layoutNameRef.current = name;
      setLayoutName(name);
      storeLayoutName(name);
    } catch (e) {
      notify(`Renaming failed: ${e instanceof Error ? e.message : e}`, 'error');
    }
  }

  // --- System state (volume, mute/mic tiles; live sources only when the layout uses them) ---
  const liveKey = useMemo(() => (layout ? liveSources(layout).join(',') : ''), [layout]);
  const pollState = useRef<() => void>(() => {});
  useEffect(() => {
    const live = liveKey ? liveKey.split(',') : [];
    const tick = () => {
      if (!document.hidden) api.state(live).then(setAudio).catch(() => {});
    };
    pollState.current = tick;
    tick();
    const timer = window.setInterval(tick, STATE_POLL_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [liveKey]);

  const changeBrightness = useCallback((v: number) => {
    setBrightness(v);
    try {
      localStorage.setItem(BRIGHTNESS_KEY, String(v));
    } catch {
      /* private mode */
    }
  }, []);

  const changeKeepAwake = useCallback((on: boolean) => {
    setKeepAwake(on);
    try {
      localStorage.setItem(AWAKE_KEY, on ? '1' : '0');
    } catch {
      /* private mode */
    }
  }, []);

  /** Screen actions are this device's settings, handled here without the server. */
  const runScreen = useCallback(
    (action: Action, silent: boolean): boolean => {
      if (action.type === 'screen.brightness') {
        const v = Number(action.value);
        if (!Number.isFinite(v)) return false;
        changeBrightness(Math.round(Math.min(100, Math.max(MIN_BRIGHTNESS, v))));
        return true;
      }
      if (action.type === 'screen.keep_awake_toggle') {
        if (!wakeLockSupported()) {
          if (!silent) notify('Keep screen on is not available here', 'error');
          return false;
        }
        changeKeepAwake(!keepAwake);
        return true;
      }
      return false;
    },
    [changeBrightness, changeKeepAwake, keepAwake, notify],
  );

  const run = useCallback(
    async (action: Action, silent = false): Promise<boolean> => {
      if (!silent) haptic(8);
      if (isScreenAction(action.type)) return runScreen(action, silent);
      try {
        const res = await api.action(action);
        // The reply carries only the audio part; live values stay until the next poll.
        if (res.state) setAudio((prev) => ({ ...prev, ...res.state! }));
        // A new track shows up in the player's session a moment later.
        if (action.type.startsWith('media.') && liveKey.includes('media')) window.setTimeout(() => pollState.current(), MEDIA_REFRESH_MS);
        // Effect buttons light up by the current effect, which the reply doesn't carry.
        if (action.type.startsWith('rgb.') && liveKey.includes('rgb')) pollState.current();
        return true;
      } catch (e) {
        if (!silent) notify(e instanceof Error ? e.message : 'Error', 'error');
        return false;
      }
    },
    [notify, runScreen, liveKey],
  );

  // The poll is slow; a sound that ends earlier would keep its border until then.
  const soundEnd = useMemo(() => {
    const left = (audio?.sounds ?? []).map((s) => s.left_ms).filter((ms): ms is number => ms !== null);
    return left.length ? Math.min(...left) : null;
  }, [audio?.sounds]);
  useEffect(() => {
    if (soundEnd === null) return;
    const timer = window.setTimeout(() => pollState.current(), soundEnd + SOUND_END_SLACK_MS);
    return () => window.clearTimeout(timer);
  }, [soundEnd, audio?.sounds]);

  // Without Wake Lock support (no HTTPS) the screen isn't kept on, whatever the setting says.
  const deckState = useMemo<DeckState | null>(
    () => (audio ? { ...audio, brightness, keepAwake: keepAwake && wakeLockSupported() } : null),
    [audio, brightness, keepAwake],
  );

  // --- Page switching by swipe ---------------------------------------------------------
  const pager = usePager({
    count: layout?.pages.length ?? 1,
    index: pageIdx,
    onIndex: goTo,
    onProgress: (pos) => movePill(pillRef.current, pos),
  });

  // --- Editing -------------------------------------------------------------------------
  /** Editing needs the password again, unless it was confirmed in the last minutes. */
  const ensureElevated = useCallback(async () => !!(await api.session().catch(() => null))?.elevated || askPassword(), []);

  const editingRef = useRef(editing);
  editingRef.current = editing;
  // Edit mode shows at once; the server refuses changes without the password anyway.
  const startEditing = useCallback(async () => {
    setEditing(true);
    api.catalog().then(setCatalog).catch(() => {});
    const session = await api.session().catch(() => null);
    if (session?.elevated || !editingRef.current) return;
    if (!(await askPassword())) setEditing(false);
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

  /** Mixer rows: one styling tile per app in the page. */
  function saveRow(pageId: string, tile: Tile) {
    update((l) => ({
      ...l,
      pages: l.pages.map((p) =>
        p.id === pageId ? { ...p, tiles: [...p.tiles.filter((t) => t.app !== tile.app), tile] } : p,
      ),
    }));
  }

  function resetRow(pageId: string, app: string) {
    update((l) => ({
      ...l,
      pages: l.pages.map((p) => (p.id === pageId ? { ...p, tiles: p.tiles.filter((t) => t.app !== app) } : p)),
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
  const swallowClick = useRef(false);
  const cancelPress = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  };
  // In edit mode, taps count on release instead of on click, which iOS delays or drops right
  // after a long press: on a control they press it, on empty space they end edit mode.
  const tap = useRef<{ id: number; x: number; y: number; control: HTMLElement | null } | null>(null);
  const deckPress = editing
    ? {
        onPointerUp: (e: React.PointerEvent) => {
          const t = tap.current;
          tap.current = null;
          if (t?.id !== e.pointerId || Math.hypot(e.clientX - t.x, e.clientY - t.y) > TAP_TOLERANCE_PX) return;
          if (t.control) t.control.click();
          else setEditing(false);
          swallowClick.current = true;
        },
        onPointerCancel: () => {
          tap.current = null;
        },
      }
    : {
        onPointerDown: (e: React.PointerEvent) => {
          // Not on controls that use holding themselves (sliders, text fields, menus).
          if (e.button > 0 || (e.target as Element).closest(LONG_PRESS_IGNORE)) return;
          cancelPress();
          const timer = window.setTimeout(() => {
            press.current = null;
            swallowClick.current = true;
            haptic(15);
            startEditing();
          }, LONG_PRESS_MS);
          press.current = { x: e.clientX, y: e.clientY, timer };
        },
        onPointerMove: (e: React.PointerEvent) => {
          const p = press.current;
          if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > TAP_TOLERANCE_PX) cancelPress();
        },
        onPointerUp: cancelPress,
        onPointerCancel: cancelPress,
        onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
      };
  // Always attached (the mode has already changed when it fires): the click that follows a
  // long press or an edit mode tap must not press anything (again). Touch devices often send
  // no such click, so the next press ends the waiting and counts right away.
  const onNewPress = (e: React.PointerEvent) => {
    swallowClick.current = false;
    tap.current = null;
    const target = e.target as Element;
    if (!editing || e.button > 0 || target.closest('.sheet-backdrop')) return;
    const control = target.closest<HTMLElement>(EDIT_CONTROL);
    // A mouse always sends its click.
    if (control ? e.pointerType === 'mouse' : target.closest('input, select, textarea, a, .tile-wrap, .menu-wrap')) return;
    tap.current = { id: e.pointerId, x: e.clientX, y: e.clientY, control };
  };
  const swallowLongPressClick = (e: React.MouseEvent) => {
    if (!swallowClick.current) return;
    swallowClick.current = false;
    e.stopPropagation();
    e.preventDefault();
  };

  async function logout() {
    if (!confirm('Sign out on this device?')) return;
    await api.logout().catch(() => {});
    onLogout();
  }

  if (!layout) return <div className="center muted">Loading layout …</div>;
  const current = layout.pages[Math.min(pageIdx, layout.pages.length - 1)];

  return (
    <ImageRepairContext.Provider value={repairImage}>
      <div className={`deck${editing ? ' editing' : ''}`} onPointerDownCapture={onNewPress} onClickCapture={swallowLongPressClick} {...deckPress} style={{ '--edge': `${layout.edge ?? DEFAULT_EDGE}px`, '--spacing': (layout.spacing ?? DEFAULT_SPACING) / 100 } as React.CSSProperties}>
        <main className="pages" {...pager.handlers}>
          <div className="pages-track" ref={pager.trackRef}>
          {layout.pages.map((page, i) => (
            <section className={`page${layout.center ? ' centered' : ''}`} key={page.id}>
              {page.kind === 'clipboard' ? (
                <ClipboardPage active={i === pageIdx} onRun={run} notify={notify} />
              ) : page.kind === 'mixer' ? (
                <MixerPage
                  page={page}
                  active={i === pageIdx}
                  editing={editing}
                  state={deckState}
                  onRun={run}
                  onEditRow={(edit) => void ensureElevated().then((ok) => ok && setRowEdit({ ...edit, pageId: page.id }))}
                />
              ) : (
                <GridPage
                  page={gridPage(page)}
                  editing={editing}
                  state={deckState}
                  spacing={(layout.spacing ?? DEFAULT_SPACING) / 100}
                  center={!!layout.center}
                  onRun={run}
                  onEditTile={(tile) => void ensureElevated().then((ok) => ok && setTileEdit({ pageId: page.id, tile, isNew: false }))}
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
            <span className="dot-pill" ref={attachPill}>
              <span className="dot-pill-middle" />
              <span className="dot-pill-end" />
            </span>
          </nav>
          <div className="bar-side right">
            {editing && current && (
              <MainMenu
                onNewPage={addPage}
                onGlobal={() => setGlobalOpen(true)}
                onLayouts={() => setLayoutsOpen(true)}
                onLogout={logout}
                notify={notify}
              />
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
            state={deckState}
          />
        )}

        {rowEdit && (
          <MixerRowEditor
            tile={rowEdit.tile}
            name={rowEdit.name}
            custom={rowEdit.custom}
            state={deckState}
            onSave={(tile) => {
              saveRow(rowEdit.pageId, tile);
              setRowEdit(null);
            }}
            onReset={() => {
              resetRow(rowEdit.pageId, rowEdit.tile.app!);
              setRowEdit(null);
            }}
            onClose={() => setRowEdit(null)}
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
            center={!!layout.center}
            brightness={brightness}
            onBrightness={changeBrightness}
            keepAwake={keepAwake}
            onKeepAwake={changeKeepAwake}
            onChange={(patch) => update((l) => ({ ...l, ...patch }))}
            onClose={() => setGlobalOpen(false)}
          />
        )}

        {layoutsOpen && (
          <LayoutsSheet
            layout={layout}
            currentName={layoutName}
            onSelect={(name) => openLayout(name).catch((e) => notify(`Could not load layout: ${e.message}`, 'error'))}
            onRename={renameLayout}
            onCreate={createLayout}
            onImport={(l) => update(() => l)}
            onReset={() => update(() => defaultLayout())}
            onClose={() => setLayoutsOpen(false)}
          />
        )}

        {brightness < 100 && <div className="dimmer" style={{ opacity: 1 - brightness / 100 }} />}

        {toast && (
          <div key={toast.id} className={`toast ${toast.kind}`}>
            {toast.text}
          </div>
        )}
      </div>
    </ImageRepairContext.Provider>
  );
}

/** Styling tiles of mixer rows stay in the page when its type changes, but aren't buttons. */
function gridPage(page: Page): Page {
  return page.tiles.some((t) => t.app) ? { ...page, tiles: page.tiles.filter((t) => !t.app) } : page;
}

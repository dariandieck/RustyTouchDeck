import builtIn from '../../defaults/layouts/default.json';
import { actionDef } from './actions';
export { MIN_BRIGHTNESS } from './actions';
import type { Action, Layout, Page, Tile } from './types';

/** crypto.randomUUID is only available over HTTPS, hence custom IDs. */
export function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

/** This layout always exists and keeps its name; the UI recreates it from `defaultLayout()` when its file is missing. */
export const DEFAULT_LAYOUT = 'default';

/** Must match `MAX_NAME_CHARS` in src/http/layouts.rs. */
export const MAX_LAYOUT_NAME = 40;

/** The name is the file name on the PC: removes what Windows (or a URL) can't take while typing. */
export function cleanLayoutName(input: string): string {
  return input.replace(/[<>:"/\\|?*%#\u0000-\u001f\u007f-\u009f]/g, '').replace(/^[ .]+/, '');
}

/** Why a cleaned name can't be used; empty when it can. */
export function layoutNameError(name: string, others: string[]): string {
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9]) *(\.|$)/i.test(name)) return 'Name reserved by Windows';
  if (name.endsWith('.')) return 'Name must not end with a dot';
  if (others.some((o) => o.toLowerCase() === name.toLowerCase())) return 'Name already exists';
  return '';
}

export const DEFAULT_EDGE = 24;
export const DEFAULT_SPACING = 10;

export const COLORS = [
  '#1f2937',
  '#1a9fff',
  '#2563eb',
  '#7c3aed',
  '#c026d3',
  '#e11d48',
  '#ea580c',
  '#ca8a04',
  '#16a34a',
  '#0d9488',
  '#475569',
  '#0f172a',
  '#ffffff',
];

/** Border colors for active toggles; the first one is the default (accent). */
export const ACTIVE_COLORS = ['#1a9fff', '#ef4444', '#f97316', '#eab308', '#22c55e', '#a855f7', '#ec4899', '#ffffff'];

/** Colors for SVG and text pictures; the first one is the default. */
export const ICON_COLORS = ['#ffffff', '#0f172a', '#1a9fff', '#ef4444', '#f97316', '#eab308', '#22c55e', '#a855f7', '#ec4899'];

export const EMOJIS = [
  '🔊', '🔉', '🔈', '🔇', '🎙️', '🎤', '🎧', '⏮️', '⏯️', '⏭️', '⏹️', '🎵', '🎶',
  '🚀', '🎮', '💬', '🌐', '📁', '📝', '📊', '⚙️', '🖥️', '💻', '🔒', '💾'
];

/** Picture of a new button before it has an action. */
export const NEW_TILE_SVG = 'plus';

export function makeTile(action: Action | undefined, overrides: Partial<Tile> = {}): Tile {
  const def = actionDef(action?.type);
  return {
    id: uid(),
    kind: 'button',
    label: def?.label ?? 'New',
    icon: '',
    iconMode: 'svg',
    svg: def?.svg ?? NEW_TILE_SVG,
    color: COLORS[0],
    w: 1,
    h: 1,
    action,
    ...overrides,
  };
}

export function makePage(name: string, kind: Page['kind'] = 'grid'): Page {
  return { id: uid(), name, kind, columns: 5, tiles: [] };
}

/** The server writes the same file into a new data folder (restore_files in src/config.rs). */
export function defaultLayout(): Layout {
  return structuredClone(builtIn) as Layout;
}

/** Roughly checks the structure so a broken import doesn't break the UI. */
export function isLayout(value: unknown): value is Layout {
  const v = value as Layout;
  return !!v && Array.isArray(v.pages) && v.pages.length > 0 && v.pages.every((p) => typeof p.id === 'string' && Array.isArray(p.tiles));
}

/** Older layouts carry a name of their own; now the file name counts. */
export function withoutName(layout: Layout): Layout {
  const { name: _, ...rest } = layout as Layout & { name?: string };
  return rest;
}

/** Portrait screens are narrower, so fewer columns keep the tiles usable. */
export function portraitColumns(page: Page): number {
  return page.columnsPortrait ?? Math.max(2, Math.round(page.columns * 0.6));
}

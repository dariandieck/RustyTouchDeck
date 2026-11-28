import { actionDef, newAction } from './actions';
import type { Action, Layout, Page, Tile } from './types';

/** crypto.randomUUID is only available over HTTPS, hence custom IDs. */
export function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

/** This layout always exists; the UI recreates it from `defaultLayout()` when its file is missing. */
export const DEFAULT_LAYOUT_ID = 'default';

/** File-name-safe ID for a new layout (the server accepts a-z, 0-9, - and _). */
export function newLayoutId(): string {
  return `l-${uid()}`;
}

export const DEFAULT_EDGE = 24;
export const DEFAULT_SPACING = 10;
/** Lower limit, so the page can't be dimmed into unusable darkness. */
export const MIN_BRIGHTNESS = 15;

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

export function makeTile(action: Action | undefined, overrides: Partial<Tile> = {}): Tile {
  const def = actionDef(action?.type);
  return {
    id: uid(),
    kind: 'button',
    label: def?.label ?? 'New',
    icon: def?.icon ?? '➕',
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

const a = newAction;

export function defaultLayout(): Layout {
  const media = makePage('Media');
  media.tiles = [
    makeTile(a('media.previous'), { label: 'Back' }),
    makeTile(a('media.play_pause'), { color: '#1a9fff' }),
    makeTile(a('media.next'), { label: 'Skip' }),
    makeTile(a('audio.mute_toggle'), { label: 'Mute' }),
    makeTile(a('audio.mic_toggle'), { label: 'Mic', color: '#e11d48' }),
    makeTile(a('audio.volume_down')),
    makeTile(a('audio.volume_up')),
    makeTile(undefined, { kind: 'slider', slider: 'volume', label: 'Volume', icon: '🎚️', w: 2 }),
    makeTile(a('audio.output_cycle'), { label: 'Output', color: '#7c3aed' }),
  ];

  const apps = makePage('Apps');
  apps.tiles = [
    makeTile({ type: 'program.run', id: 'notepad' }, { label: 'Notepad', icon: '📝' }),
    makeTile({ type: 'program.run', id: 'explorer' }, { label: 'Downloads', icon: '📁', color: '#ca8a04' }),
    makeTile({ type: 'program.run', id: 'taskmanager' }, { label: 'Task Manager', icon: '📊' }),
    makeTile({ type: 'input.keys', combo: 'win+d' }, { label: 'Desktop', icon: '🖥️' }),
    makeTile({ type: 'input.keys', combo: 'win+shift+s' }, { label: 'Screenshot', icon: '📸', color: '#0d9488' }),
    makeTile({ type: 'input.type', text: '¯\\_(ツ)_/¯' }, { label: 'Shrug', icon: '🤷' }),
    makeTile({ type: 'input.type', text: '👍' }, { label: 'Thumbs up', icon: '👍' }),
  ];

  const rgb = makePage('RGB');
  rgb.tiles = [
    makeTile(a('rgb.toggle'), { color: '#7c3aed' }),
    makeTile(a('rgb.previous')),
    makeTile(a('rgb.next')),
    makeTile(a('rgb.shuffle'), { color: '#c026d3' }),
    makeTile({ type: 'rgb.brightness', value: 100 }, { label: 'Bright', icon: '☀️' }),
    makeTile({ type: 'rgb.brightness', value: 30 }, { label: 'Dimmed', icon: '🌙' }),
  ];

  return { version: 1, name: 'Default', pages: [media, apps, rgb, makePage('Clipboard', 'clipboard')] };
}

/** Roughly checks the structure so a broken import doesn't break the UI. */
export function isLayout(value: unknown): value is Layout {
  const v = value as Layout;
  return !!v && Array.isArray(v.pages) && v.pages.length > 0 && v.pages.every((p) => typeof p.id === 'string' && Array.isArray(p.tiles));
}

/** Portrait screens are narrower, so fewer columns keep the tiles usable. */
export function portraitColumns(page: Page): number {
  return page.columnsPortrait ?? Math.max(2, Math.round(page.columns * 0.6));
}

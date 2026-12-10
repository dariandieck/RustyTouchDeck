import { actionDef, newAction } from './actions';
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

const a = newAction;

function page(name: string, columns: number, columnsPortrait: number | undefined, tiles: Tile[], kind: Page['kind'] = 'grid'): Page {
  return { ...makePage(name, kind), columns, columnsPortrait, tiles };
}

const svg = (name: string, iconColor?: string): Partial<Tile> => ({ iconMode: 'svg', svg: name, iconColor });
const text = (value: string, iconColor?: string): Partial<Tile> => ({ iconMode: 'text', text: value, iconColor });
const run = (kind: 'program' | 'open' | 'script', id: string): Action => ({ type: kind, id });

const WHITE = '#ffffff';
const RED = '#ef4444';
const GREEN = '#22c55e';

/**
 * Built from the user's own layout. Program IDs match the config.toml template; output
 * devices exist on the user's PC only. The Spotify image is downloaded again from its
 * web address when missing; the uploaded Task Manager image has no source and falls back
 * to the placeholder elsewhere.
 */
export function defaultLayout(): Layout {
  const media = page('Media', 6, 3, [
    makeTile(a('media.previous'), svg('rewind', RED)),
    makeTile(a('media.play_pause'), svg('play-pause', WHITE)),
    makeTile(a('media.next'), svg('fast-forward', GREEN)),
    makeTile(undefined, {
      kind: 'slider',
      slider: 'volume',
      label: 'Volume',
      w: 2,
      fillColor: GREEN,
      iconScale: 1.15,
      iconFollowsSystem: true,
      ...svg('pizza', WHITE),
    }),
    makeTile({ type: 'audio.volume_set', value: 100 }, { color: '#7c3aed', iconScale: 0.75, ...text('100% Audio', WHITE) }),
    makeTile(a('audio.volume_down'), { color: '#e11d48', ...svg('volume-minus', WHITE) }),
    makeTile(a('audio.mute_toggle'), { activeColor: RED, iconFollowsSystem: true, ...svg('volume-high', RED) }),
    makeTile(a('audio.volume_up'), { color: '#16a34a', ...svg('volume-plus', WHITE) }),
    makeTile(a('audio.mic_toggle'), { activeColor: RED, iconFollowsSystem: true, ...svg('mic', RED) }),
    makeTile({ type: 'audio.output_set', device: 'Lautsprecher (7.1 Surround Sound)' }, { activeColor: '#0dfff3', ...svg('headset') }),
    makeTile({ type: 'audio.output_set', device: 'Lautsprecher (Realtek(R) Audio)' }, { activeColor: '#a855f7', ...svg('speaker') }),
  ]);

  const app = page('App', 6, 3, [
    makeTile(undefined, { label: 'Last commit', color: '#1a9fff', w: 3, ...text('Last commit: <<commit_message>>') }),
    makeTile(undefined, { label: 'Version', color: '#7c3aed', ...text('v<<version>>', WHITE) }),
    makeTile(undefined, { label: 'Commit', color: '#0d9488', w: 2, ...text('<<commit_hash>>') }),
  ]);

  const rgb = page('RGB', 6, 3, [
    makeTile(a('rgb.shuffle'), { color: '#2563eb', ...svg('dice', WHITE) }),
    makeTile(a('rgb.previous'), svg('arrow-left')),
    makeTile(a('rgb.next'), svg('arrow-right')),
    makeTile(undefined, { label: 'Current effect', color: '#c026d3', w: 4, ...text('Current effect: <<rgb_effect>>', WHITE) }),
  ]);

  const programs = page('Programs', 6, 2, [
    makeTile(run('program', 'notepad'), { label: 'Notepad', ...svg('clipboard') }),
    makeTile(run('program', 'task_manager'), { label: 'Task Manager', iconMode: 'image', image: '/api/images/task_manager_icon.png' }),
    makeTile(run('script', 'lock'), { label: 'Lock', ...svg('lock') }),
    makeTile(run('program', 'spotify'), {
      label: 'Spotify',
      iconMode: 'image',
      image: '/api/images/spotify_icon.png',
    }),
    makeTile(run('open', 'downloads_directory'), { label: 'Downloads', ...svg('folder-open') }),
    makeTile(run('open', 'steam_clustertruck'), { label: 'Clustertruck', ...svg('gamepad') }),
    makeTile(
      {
        type: 'sequence',
        delay_ms: 150,
        steps: [
          { type: 'input.keys', combo: 'win+r' },
          { type: 'input.type', text: 'cmd\n' },
        ],
      },
      { label: 'Terminal',...svg('terminal') },
    ),
  ]);

  return {
    version: 1,
    edge: 55,
    spacing: 11,
    pages: [media, app, rgb, programs, page('Clipboard', 5, undefined, [], 'clipboard')],
  };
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

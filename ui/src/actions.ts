import type { Action, DeckState } from './types';

/** Lower limit, so the page can't be dimmed into unusable darkness. */
export const MIN_BRIGHTNESS = 5;

/**
 * Catalog of all action types for the editor.
 * `type` must exactly match the `#[serde(rename = ...)]` in `src/actions/mod.rs`.
 * New feature = entry here + variant in the server.
 */

export type FieldType =
  | 'effect' // SignalRGB effect from `effects` in config.toml
  | 'text'
  | 'url' // text with the URL keyboard
  | 'textarea'
  | 'number'
  | 'entry' // config.toml entry of the action's kind ([program.<id>], [open.<id>], [script.<id>])
  | 'output' // one audio output device
  | 'outputs' // several audio output devices
  | 'sound' // soundboard file on the PC (also sets `url` for a downloaded one)
  | 'select' // one of `options`
  | 'json';

export interface Field {
  key: string;
  label: string;
  type: FieldType;
  placeholder?: string;
  help?: string;
  min?: number;
  max?: number;
  default?: unknown;
  options?: { value: string; label: string }[];
  /** Output field: empty means the default device. */
  optional?: boolean;
}

export interface ActionDef {
  type: string;
  group: string;
  label: string;
  /** Built-in SVG (svgIcons.ts): picture of new buttons and shown in the action list. */
  svg: string;
  fields?: Field[];
  /** Tile lights up while this state is active (e.g. muted). */
  active?: (s: DeckState, action: Action) => boolean;
}

export const GROUPS = ['Execute', 'Media', 'Audio', 'Sound', 'RGB', 'Input', 'Screen', 'Advanced'] as const;

/**
 * Screen actions change this device's own settings (Deck.tsx) and never reach the server,
 * so they don't work as macro steps.
 */
/** Effect name of a config entry, without its `?param=value` part. */
export function effectName(entry: unknown): string {
  return typeof entry === 'string' ? entry.split('?')[0].trim() : '';
}

export const isScreenAction = (type: string) => type.startsWith('screen.');

export const ACTIONS: ActionDef[] = [
  { type: 'program', group: 'Execute', label: 'Program', svg: 'rocket', fields: [{ key: 'id', label: 'Program', type: 'entry' }] },
  { type: 'open', group: 'Execute', label: 'Open', svg: 'folder', fields: [{ key: 'id', label: 'Target', type: 'entry' }] },
  { type: 'script', group: 'Execute', label: 'Script', svg: 'terminal', fields: [{ key: 'id', label: 'Script', type: 'entry' }] },
  {
    type: 'url.open',
    group: 'Execute',
    label: 'Open URL',
    svg: 'globe',
    fields: [{ key: 'url', label: 'URL', type: 'url', placeholder: 'https://…' }],
  },

  { type: 'media.play_pause', group: 'Media', label: 'Play / Pause', svg: 'play-pause' },
  { type: 'media.next', group: 'Media', label: 'Next track', svg: 'next' },
  { type: 'media.previous', group: 'Media', label: 'Previous track', svg: 'previous' },
  { type: 'media.stop', group: 'Media', label: 'Stop', svg: 'stop' },
  {
    type: 'media.seek_forward',
    group: 'Media',
    label: 'Skip forward',
    svg: 'skip-forward',
    fields: [{ key: 'seconds', label: 'Seconds', type: 'number', min: 1, max: 600, default: 10 }],
  },
  {
    type: 'media.seek_back',
    group: 'Media',
    label: 'Skip back',
    svg: 'skip-back',
    fields: [{ key: 'seconds', label: 'Seconds', type: 'number', min: 1, max: 600, default: 10 }],
  },

  {
    type: 'audio.volume_up',
    group: 'Audio',
    label: 'Volume up',
    svg: 'volume-plus',
    fields: [{ key: 'step', label: 'Step (%)', type: 'number', min: 1, max: 50, default: 5 }],
  },
  {
    type: 'audio.volume_down',
    group: 'Audio',
    label: 'Volume down',
    svg: 'volume-minus',
    fields: [{ key: 'step', label: 'Step (%)', type: 'number', min: 1, max: 50, default: 5 }],
  },
  {
    type: 'audio.volume_set',
    group: 'Audio',
    label: 'Set volume',
    svg: 'volume-mid',
    fields: [{ key: 'value', label: 'Volume (%)', type: 'number', min: 0, max: 100, default: 30 }],
  },
  { type: 'audio.mute_toggle', group: 'Audio', label: 'Mute on/off', svg: 'volume-mute', active: (s) => s.muted },
  { type: 'audio.mic_toggle', group: 'Audio', label: 'Microphone on/off', svg: 'mic', active: (s) => s.mic_muted === true },
  {
    type: 'audio.output_set',
    group: 'Audio',
    label: 'Set output device',
    svg: 'headphones',
    fields: [{ key: 'device', label: 'Device', type: 'output', optional: true }],
    active: (s, a) => outputMatches(s.output, a.device),
  },
  {
    type: 'audio.output_cycle',
    group: 'Audio',
    label: 'Cycle output device',
    svg: 'repeat',
    fields: [{ key: 'devices', label: 'Between these devices', type: 'outputs', default: [] }],
  },

  {
    type: 'sound.play',
    group: 'Sound',
    label: 'Play sound',
    svg: 'megaphone',
    fields: [
      { key: 'file', label: 'Sound', type: 'sound' },
      {
        key: 'repeat',
        label: 'Press while playing',
        type: 'select',
        default: 'restart',
        options: [
          { value: 'restart', label: 'Restart' },
          { value: 'overlap', label: 'Play again on top' },
          { value: 'stop', label: 'Stop' },
        ],
      },
      { key: 'volume', label: 'Volume (%)', type: 'number', min: 0, max: 100, default: 100 },
      { key: 'device', label: 'Output device', type: 'output', optional: true },
    ],
    active: (s, a) => !!s.sounds?.some((p) => p.name === a.file),
  },

  { type: 'rgb.next', group: 'RGB', label: 'Next effect', svg: 'fast-forward' },
  { type: 'rgb.previous', group: 'RGB', label: 'Previous effect', svg: 'rewind' },
  { type: 'rgb.shuffle', group: 'RGB', label: 'Random effect', svg: 'dice' },
  {
    type: 'rgb.apply_effect',
    group: 'RGB',
    label: 'Set effect',
    svg: 'sparkles',
    fields: [{ key: 'effect', label: 'Effect', type: 'effect' }],
    // The current effect is the one a button applied last, compared with its parameters.
    active: (s, a) => !!s.rgb?.effect && s.rgb.effect === a.effect,
  },

  {
    type: 'input.keys',
    group: 'Input',
    label: 'Key combination',
    svg: 'keyboard',
    fields: [
      {
        key: 'combo',
        label: 'Keys',
        type: 'text',
        placeholder: 'ctrl+shift+esc',
      },
    ],
  },
  {
    type: 'input.type',
    group: 'Input',
    label: 'Type text',
    svg: 'type',
    fields: [{ key: 'text', label: 'Text', type: 'textarea', placeholder: 'Typed character by character...' }],
  },
  {
    type: 'input.paste',
    group: 'Input',
    label: 'Paste text',
    svg: 'clipboard',
    fields: [{ key: 'text', label: 'Text', type: 'textarea', placeholder: 'Pasted all at once via clipboard...' }],
  },

  {
    type: 'screen.brightness',
    group: 'Screen',
    label: 'Screen brightness',
    svg: 'sun',
    fields: [{ key: 'value', label: 'Brightness (%)', type: 'number', min: MIN_BRIGHTNESS, max: 100, default: 50 }],
  },
  { type: 'screen.keep_awake_toggle', group: 'Screen', label: 'Keep screen on', svg: 'eye', active: (s) => s.keepAwake },

  {
    type: 'sequence',
    group: 'Advanced',
    label: 'Macro (multiple actions)',
    svg: 'puzzle',
    fields: [
      {
        key: 'steps',
        label: 'Steps (JSON)',
        type: 'json',
        default: [{ type: 'input.keys', combo: 'win+r' }, { type: 'input.type', text: 'cmd\n' }],
      },
      { key: 'delay_ms', label: 'Pause between steps (ms)', type: 'number', min: 0, max: 10000, default: 150 },
    ],
  },
];

const BY_TYPE = new Map(ACTIONS.map((a) => [a.type, a]));

export function actionDef(type: string | undefined): ActionDef | undefined {
  return type ? BY_TYPE.get(type) : undefined;
}

/** New action of a type with default values. */
export function newAction(type: string) {
  const def = actionDef(type);
  const action: Record<string, unknown> = { type };
  for (const f of def?.fields ?? []) {
    if (f.default !== undefined) action[f.key] = structuredClone(f.default);
  }
  return action as { type: string };
}

/** Same rule as the server's device lookup: exact name or part of the name, case-insensitive. */
function outputMatches(output: string | null, device: unknown): boolean {
  if (!output || typeof device !== 'string' || !device.trim()) return false;
  return output.toLowerCase().includes(device.trim().toLowerCase());
}

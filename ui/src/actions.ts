import type { AudioState } from './types';

/**
 * Catalog of all action types for the editor.
 * `type` must exactly match the `#[serde(rename = ...)]` in `src/actions/mod.rs`.
 * New feature = entry here + variant in the server.
 */

export type FieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'program' // pick from [actions] in config.toml
  | 'output' // one audio output device
  | 'outputs' // several audio output devices
  | 'rgbEffect'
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
}

export interface ActionDef {
  type: string;
  group: string;
  label: string;
  icon: string;
  fields?: Field[];
  /** Tile lights up while this state is active (e.g. muted). */
  active?: (s: AudioState) => boolean;
}

export const GROUPS = ['Programs', 'Input', 'Media', 'Audio', 'RGB', 'Advanced'] as const;

export const ACTIONS: ActionDef[] = [
  {
    type: 'program.run',
    group: 'Programs',
    label: 'Program / Script',
    icon: '🚀',
    fields: [{ key: 'id', label: 'Action from config.toml', type: 'program' }],
  },

  {
    type: 'input.keys',
    group: 'Input',
    label: 'Key combination',
    icon: '⌨️',
    fields: [
      {
        key: 'combo',
        label: 'Keys',
        type: 'text',
        placeholder: 'ctrl+shift+esc',
        help: 'Join keys with +, separate multiple combinations with spaces. Names: ctrl, shift, alt, win, enter, esc, tab, space, f1–f24, up/down/left/right, home, end, pageup, del, printscreen, a–z, 0–9 …',
      },
    ],
  },
  {
    type: 'input.type',
    group: 'Input',
    label: 'Type text',
    icon: '🔤',
    fields: [
      { key: 'text', label: 'Text', type: 'textarea', placeholder: '¯\\_(ツ)_/¯', help: 'Typed character by character. Emojis and special characters work.' },
    ],
  },
  {
    type: 'input.paste',
    group: 'Input',
    label: 'Paste text',
    icon: '📋',
    fields: [{ key: 'text', label: 'Text', type: 'textarea', help: 'Via the clipboard + Ctrl+V. Faster for long texts.' }],
  },

  { type: 'media.play_pause', group: 'Media', label: 'Play / Pause', icon: '⏯️' },
  { type: 'media.next', group: 'Media', label: 'Next track', icon: '⏭️' },
  { type: 'media.previous', group: 'Media', label: 'Previous track', icon: '⏮️' },
  { type: 'media.stop', group: 'Media', label: 'Stop', icon: '⏹️' },

  {
    type: 'audio.volume_up',
    group: 'Audio',
    label: 'Volume up',
    icon: '🔊',
    fields: [{ key: 'step', label: 'Step (%)', type: 'number', min: 1, max: 50, default: 5 }],
  },
  {
    type: 'audio.volume_down',
    group: 'Audio',
    label: 'Volume down',
    icon: '🔉',
    fields: [{ key: 'step', label: 'Step (%)', type: 'number', min: 1, max: 50, default: 5 }],
  },
  {
    type: 'audio.volume_set',
    group: 'Audio',
    label: 'Set volume',
    icon: '🎚️',
    fields: [{ key: 'value', label: 'Volume (%)', type: 'number', min: 0, max: 100, default: 30 }],
  },
  { type: 'audio.mute_toggle', group: 'Audio', label: 'Mute on/off', icon: '🔇', active: (s) => s.muted },
  { type: 'audio.mic_toggle', group: 'Audio', label: 'Microphone on/off', icon: '🎤', active: (s) => s.mic_muted === true },
  {
    type: 'audio.output_set',
    group: 'Audio',
    label: 'Set output device',
    icon: '🎧',
    fields: [{ key: 'device', label: 'Device', type: 'output' }],
  },
  {
    type: 'audio.output_cycle',
    group: 'Audio',
    label: 'Cycle output device',
    icon: '🔁',
    fields: [{ key: 'devices', label: 'Between these devices (empty = all)', type: 'outputs', default: [] }],
  },

  {
    type: 'rgb.effect',
    group: 'RGB',
    label: 'Set effect',
    icon: '🌈',
    fields: [{ key: 'name', label: 'Effect', type: 'rgbEffect' }],
  },
  {
    type: 'rgb.brightness',
    group: 'RGB',
    label: 'Brightness',
    icon: '💡',
    fields: [{ key: 'value', label: 'Brightness (%)', type: 'number', min: 0, max: 100, default: 100 }],
  },
  { type: 'rgb.toggle', group: 'RGB', label: 'RGB on/off', icon: '🌓' },
  { type: 'rgb.next', group: 'RGB', label: 'Next effect', icon: '⏩' },
  { type: 'rgb.previous', group: 'RGB', label: 'Previous effect', icon: '⏪' },
  { type: 'rgb.shuffle', group: 'RGB', label: 'Random effect', icon: '🎲' },

  {
    type: 'sequence',
    group: 'Advanced',
    label: 'Macro (multiple actions)',
    icon: '🧩',
    fields: [
      {
        key: 'steps',
        label: 'Steps (JSON)',
        type: 'json',
        default: [{ type: 'input.keys', combo: 'win+r' }, { type: 'input.type', text: 'notepad\n' }],
        help: 'List of actions in the same format as above, e.g. {"type":"input.keys","combo":"ctrl+c"}.',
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

import type { DeckState, Tile } from './types';

const PLACEHOLDER_COLORS = [
  '#ef4444', '#f97316', '#f59e0b', '#84cc16', '#22c55e', '#14b8a6',
  '#06b6d4', '#3b82f6', '#6366f1', '#8b5cf6', '#d946ef', '#ec4899',
];

/** Random-looking but stable per tile, so the placeholder doesn't change on every render. */
export function placeholderColor(tile: Tile): string {
  let h = 0;
  for (const ch of tile.id) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return PLACEHOLDER_COLORS[Math.abs(h) % PLACEHOLDER_COLORS.length];
}

/** "Task Manager" -> "TM", "Notepad" -> "No". */
export function initials(label: string): string {
  const [first, second] = (label.match(/[\p{L}\p{N}]+/gu) ?? []).map((w) => Array.from(w));
  if (!first) return '?';
  if (!second) return first[0].toUpperCase() + (first[1] ?? '').toLowerCase();
  return (first[0] + second[0]).toUpperCase();
}

/** Stable pseudo-random number in [0, 1) per tile id and salt. */
export function tileRandom(id: string, salt: number): number {
  let h = Math.imul(salt + 1, 2654435761);
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 2246822519);
  // Final avalanche (MurmurHash3 fmix32), so similar ids give unrelated values.
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return ((h >>> 0) % 10000) / 10000;
}

/**
 * iOS-style jiggle per tile: rotation of about ±1° every 0.12–0.15 s plus a 1–1.5 px drift,
 * each with its own random phase so tiles don't rock in unison.
 */
export function wiggleStyle(id: string, w: number, h: number): Record<string, string> {
  const dur = 0.12 + tileRandom(id, 1) * 0.03;
  const drift = 0.26 + tileRandom(id, 5) * 0.1;
  // Our tiles are larger than iOS icons and big tiles move further at their edges,
  // so the angle is smaller than iOS' ±2° and shrinks with tile size.
  const amp = (1 + tileRandom(id, 3) * 0.4) / Math.sqrt(w * h);
  return {
    '--wd': `${dur.toFixed(3)}s`,
    '--wdl': `${(-tileRandom(id, 2) * dur * 2).toFixed(3)}s`,
    '--wa': `${amp.toFixed(2)}deg`,
    '--wm': `${drift.toFixed(3)}s`,
    '--wml': `${(-tileRandom(id, 6) * drift).toFixed(3)}s`,
    '--wx': `${(1 + tileRandom(id, 7) * 0.5).toFixed(2)}px`,
    '--wy': `${(1 + tileRandom(id, 8) * 0.5).toFixed(2)}px`,
  };
}

const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u;

/**
 * The emoji the user just typed into a field that held `previous`, or null if the input
 * contains no new emoji (letters, deletions): the field accepts exactly one emoji.
 */
export function typedEmoji(input: string, previous: string): string | null {
  const graphemes = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(input), (s) => s.segment);
  const old = graphemes.indexOf(previous);
  if (old >= 0) graphemes.splice(old, 1);
  return graphemes.find((g) => EMOJI.test(g)) ?? null;
}

/** Speaker icons from silent to loudest, each with the volume it starts at. Emoji have no three-wave speaker, hence fewer steps. */
const VOLUME_EMOJIS = [
  { icon: '🔈', from: 0 },
  { icon: '🔉', from: 1 },
  { icon: '🔊', from: 50 },
];
const VOLUME_SVGS = [
  { icon: 'volume-off', from: 0 },
  { icon: 'volume-low', from: 1 },
  { icon: 'volume-mid', from: 33 },
  { icon: 'volume-high', from: 66 },
];

/** Dimmed and bright sun; emoji and SVG share the steps. */
const BRIGHTNESS_EMOJIS = [
  { icon: '🔅', from: 0 },
  { icon: '🔆', from: 50 },
];
const BRIGHTNESS_SVGS = [
  { icon: 'sun-dim', from: 0 },
  { icon: 'sun', from: 50 },
];

export type FollowedState = 'volume' | 'mic' | 'brightness' | 'awake';

/** Which system or device state a tile's picture can follow. */
export function followedState(tile: Tile): FollowedState | null {
  if (tile.kind === 'slider') return tile.slider === 'brightness' ? 'brightness' : 'volume';
  if (tile.action?.type === 'audio.mute_toggle') return 'volume';
  if (tile.action?.type === 'audio.mic_toggle') return 'mic';
  if (tile.action?.type === 'screen.keep_awake_toggle') return 'awake';
  return null;
}

/** Picture modes that can follow: no emoji exists for a muted microphone or a closed eye. */
export function canFollowSystem(tile: Tile): boolean {
  const state = followedState(tile);
  if (state === 'mic' || state === 'awake') return tile.iconMode === 'svg';
  return state !== null && (tile.kind === 'slider' || tile.iconMode === 'emoji' || tile.iconMode === 'svg');
}

const level = (levels: { icon: string; from: number }[], value: number) => (levels.filter((l) => Math.round(value) >= l.from).at(-1) ?? levels[0]).icon;

/**
 * With `iconFollowsSystem`, an emoji or SVG picture is replaced by the icon for the state:
 * the speaker matching the volume (mute icon while muted), mic on/off, the sun matching
 * the page brightness or an open/closed eye for keep screen on.
 * Without it the picture never changes.
 */
/** Speaker SVG for a volume (0–100). */
// 0 shows as muted at once while a slider is dragged there; the server mutes at 0 too.
export function volumeSvg(volume: number, muted: boolean): string {
  return muted || volume <= 0 ? 'volume-mute' : level(VOLUME_SVGS, volume);
}

export function systemIcon(tile: Tile, s: Pick<DeckState, 'volume' | 'muted' | 'mic_muted' | 'brightness' | 'keepAwake'>): Tile {
  if (!(tile.iconFollowsSystem ?? tile.iconFollowsVolume) || !canFollowSystem(tile)) return tile;
  const svg = tile.iconMode === 'svg';
  switch (followedState(tile)) {
    case 'mic':
      // null = no microphone: keep the picked icon.
      return s.mic_muted === null ? tile : { ...tile, svg: s.mic_muted ? 'mic-off' : 'mic' };
    case 'awake':
      return { ...tile, svg: s.keepAwake ? 'eye' : 'eye-closed' };
    case 'brightness':
      return svg ? { ...tile, svg: level(BRIGHTNESS_SVGS, s.brightness) } : { ...tile, icon: level(BRIGHTNESS_EMOJIS, s.brightness) };
    default:
      if (svg) return { ...tile, svg: volumeSvg(s.volume, s.muted) };
      return { ...tile, icon: s.muted || s.volume <= 0 ? '🔇' : level(VOLUME_EMOJIS, s.volume) };
  }
}

import type { AudioState, Tile } from './types';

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

/** Which system state a tile's picture can follow. */
export function followedState(tile: Tile): 'volume' | 'mic' | null {
  if (tile.kind === 'slider') return (tile.slider ?? 'volume') === 'volume' ? 'volume' : null;
  if (tile.action?.type === 'audio.mute_toggle') return 'volume';
  if (tile.action?.type === 'audio.mic_toggle') return 'mic';
  return null;
}

/** Picture modes that can follow: there is no emoji for a muted microphone. */
export function canFollowSystem(tile: Tile): boolean {
  const state = followedState(tile);
  if (state === 'mic') return tile.iconMode === 'svg';
  return state === 'volume' && (tile.kind === 'slider' || tile.iconMode === 'emoji' || tile.iconMode === 'svg');
}

/**
 * With `iconFollowsSystem`, an emoji or SVG picture is replaced by the icon for the system
 * state: the speaker matching the volume (mute icon while muted) or the mic on/off.
 * Without it the picture never changes.
 */
export function systemIcon(tile: Tile, audio: Pick<AudioState, 'volume' | 'muted' | 'mic_muted'>): Tile {
  if (!(tile.iconFollowsSystem ?? tile.iconFollowsVolume) || !canFollowSystem(tile)) return tile;
  if (followedState(tile) === 'mic') {
    // null = no microphone: keep the picked icon.
    return audio.mic_muted === null ? tile : { ...tile, svg: audio.mic_muted ? 'mic-off' : 'mic' };
  }
  const pick = (levels: { icon: string; from: number }[], mute: string) =>
    audio.muted ? mute : (levels.filter((l) => Math.round(audio.volume) >= l.from).at(-1) ?? levels[0]).icon;
  if (tile.iconMode === 'svg') return { ...tile, svg: pick(VOLUME_SVGS, 'volume-mute') };
  return { ...tile, icon: pick(VOLUME_EMOJIS, '🔇') };
}

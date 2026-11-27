import type { Tile } from './types';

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

/** Each tile wiggles with its own speed, phase, amplitude and direction. */
export function wiggleStyle(id: string, w: number, h: number): Record<string, string> {
  const dur = 0.11 + tileRandom(id, 1) * 0.07;
  // Big tiles move further at their edges, so they rotate less.
  const amp = (1.7 + tileRandom(id, 3) * 0.9) / Math.sqrt(w * h);
  return {
    '--wd': `${dur.toFixed(3)}s`,
    '--wdl': `${(-tileRandom(id, 2) * dur).toFixed(3)}s`,
    '--wa': `${amp.toFixed(2)}deg`,
    '--wdir': tileRandom(id, 4) < 0.5 ? 'alternate' : 'alternate-reverse',
  };
}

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

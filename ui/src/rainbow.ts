/**
 * Two special values for every color of a tile: a still rainbow and one that turns around the
 * middle. A gradient is no CSS color, so elements get a class (same name as the value, see
 * "Rainbow" in styles.css) instead of the color.
 */
export const RAINBOWS = [
  { value: 'rainbow', label: 'Rainbow' },
  { value: 'rainbow-spin', label: 'Rotating rainbow' },
];

/**
 * Starts every turning rainbow at the same moment (the page load), whenever it appears. Without
 * it, text on a tile could by chance have the same colors as the tile and vanish.
 */
export function syncRainbows() {
  document.addEventListener('animationstart', (e) => {
    if (e.animationName !== 'rainbow-spin') return;
    for (const a of (e.target as Element).getAnimations()) {
      if ((a as CSSAnimation).animationName === 'rainbow-spin') a.startTime = 0;
    }
  });
}

export function isRainbow(color?: string): boolean {
  return RAINBOWS.some((r) => r.value === color);
}

/** Class of the element that shows the color; empty for a plain color. */
export function rainbowClass(color?: string): string {
  return isRainbow(color) ? color! : '';
}

/** The color for CSS; undefined (the default color) for a rainbow. */
export function plainColor(color?: string): string | undefined {
  return isRainbow(color) ? undefined : color;
}

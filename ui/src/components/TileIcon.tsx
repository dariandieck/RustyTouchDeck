import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { expandVariables, hasBuildVariable, tileText, useAppInfo } from '../appInfo';
import { initials, placeholderColor } from '../icon';
import { ImageRepairContext } from '../imageRepair';
import { isRainbow, rainbowClass } from '../rainbow';
import { svgMarkup } from '../svgIcons';
import type { AudioState, LiveImage, Tile } from '../types';

/**
 * The picture of a button: uploaded image, generated placeholder, emoji, built-in SVG
 * or text. The frame is fixed in the middle of the tile and clips its content; scale
 * and offset only move the content inside the frame (like cropping).
 */
export function TileIcon({ tile, fallbackLabel, state = null }: { tile: Tile; fallbackLabel?: string; state?: AudioState | null }) {
  const [broken, setBroken] = useState<string | null>(null);
  const repair = useContext(ImageRepairContext);
  const imageMode = !tile.iconMode || tile.iconMode === 'image';
  const missing = imageMode && !!tile.imageUrl && (!tile.image || broken === tile.image);
  useEffect(() => {
    // Only when the image goes missing, not on every tile change.
    if (missing) repair(tile);
  }, [missing, repair]);
  const live = tile.iconMode === 'live' ? liveImage(tile, state) : undefined;
  const liveSrc = live?.src && broken !== live.src ? live.src : undefined;
  const svg = tile.iconMode === 'svg' ? svgMarkup(tile.svg) : live && !liveSrc ? svgMarkup(live.fallback) : undefined;
  const raw = tile.iconMode === 'text' ? tileText(tile) : '';
  const info = useAppInfo(hasBuildVariable(raw));
  const text = expandVariables(raw, info, state).trim() || undefined;
  const scale = tile.iconScale ?? 1;
  // Shrunk text keeps the full line width and gets a smaller font instead, so words that
  // fit side by side again move back into one line.
  const transformScale = text ? Math.max(1, scale) : scale;
  const inner = {
    transform: `translate(${tile.iconX ?? 0}%, ${tile.iconY ?? 0}%) scale(${transformScale})`,
  };

  let content;
  let frameClass = 'tile-icon';
  let frameStyle: React.CSSProperties | undefined;
  if (tile.iconMode === 'emoji') {
    content = <span className="icon-emoji">{tile.icon}</span>;
  } else if (liveSrc) {
    content = <img className="icon-img icon-live" src={liveSrc} alt="" draggable={false} onError={() => setBroken(liveSrc)} />;
  } else if (svg) {
    content = <SvgIcon markup={svg} className="icon-svg" color={tile.iconColor} />;
  } else if (text) {
    frameClass += ' icon-text-frame';
    content = <TextIcon text={text} color={tile.iconColor} shrink={Math.min(1, scale)} />;
  } else if (imageMode && tile.image && broken !== tile.image) {
    content = <img className="icon-img" src={tile.image} alt="" draggable={false} onError={() => setBroken(tile.image!)} />;
  } else {
    frameClass += ' icon-placeholder';
    frameStyle = { backgroundColor: placeholderColor(tile) };
    content = <span className="icon-initials">{initials(tile.label || fallbackLabel || '')}</span>;
  }

  return (
    <span className={frameClass} style={frameStyle}>
      <span className="tile-icon-inner" style={inner}>
        {content}
      </span>
    </span>
  );
}

export function SvgIcon({ markup, className = '', color }: { markup: string; className?: string; color?: string }) {
  if (isRainbow(color)) {
    // Strokes can't take a CSS gradient, so the icon is the mask of a rainbow box.
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" color="#000">${markup}</svg>`;
    const mask = `url("data:image/svg+xml,${encodeURIComponent(svg)}") center / contain no-repeat`;
    return <span className={`${className} svg-mask ${color}`} style={{ mask, WebkitMask: mask }} aria-hidden />;
  }
  return (
    <svg
      className={className}
      style={color ? { color } : undefined}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      // Bundled markup from svgIcons.ts; layouts only store the icon name.
      dangerouslySetInnerHTML={{ __html: markup }}
    />
  );
}

/** Font size relative to the frame height. */
const TEXT_MAX = 0.5;
const TEXT_MIN = 0.2;
const MIN_PX = 11;
const LINE_HEIGHT = 1.1;

/**
 * Text as picture: the largest font size at which the text fits the frame (words are not
 * broken). Below the minimum size the text is cut with an ellipsis instead.
 * `shrink` (scale below 1) lowers the usable height only, the line width stays.
 */
function TextIcon({ text, color, shrink }: { text: string; color?: string; shrink: number }) {
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    const frame = el?.closest('.tile-icon') as HTMLElement | null;
    if (!el || !frame) return;
    const fit = () => {
      const width = el.clientWidth;
      const height = frame.clientHeight * 0.9 * shrink;
      if (!width || !height) return;
      const fits = (px: number) => {
        el.style.fontSize = `${px}px`;
        return el.scrollWidth <= width + 0.5 && el.scrollHeight <= height + 0.5;
      };
      el.classList.remove('clamped');
      el.style.removeProperty('-webkit-line-clamp');
      const min = Math.max(MIN_PX, height * TEXT_MIN);
      let lo = min;
      let hi = Math.max(min, height * TEXT_MAX);
      if (fits(hi)) return;
      if (!fits(lo)) {
        el.classList.add('clamped');
        el.style.setProperty('-webkit-line-clamp', String(Math.max(1, Math.floor(height / (lo * LINE_HEIGHT)))));
        return;
      }
      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) / 2;
        if (fits(mid)) lo = mid;
        else hi = mid;
      }
      el.style.fontSize = `${lo}px`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(frame);
    return () => ro.disconnect();
    // A new color can set a new class, which drops 'clamped'.
  }, [text, shrink, color]);

  return (
    <span ref={ref} className={`icon-label ${rainbowClass(color)}`} style={{ lineHeight: LINE_HEIGHT, color: isRainbow(color) ? undefined : color }}>
      {/* A box as wide as the text, so one rainbow spans all its lines and not the whole label. */}
      {isRainbow(color) ? <span className="text-mask">{text}</span> : text}
    </span>
  );
}

/** Built-in icon shown while the live picture is missing (nothing playing). */
const LIVE_FALLBACK: Record<LiveImage, string> = { media_cover: 'music' };

function liveImage(tile: Tile, state: AudioState | null) {
  const src = state?.media_cover ? `/api/media-cover?k=${encodeURIComponent(state.media_cover)}` : undefined;
  return { src, fallback: LIVE_FALLBACK[tile.live ?? 'media_cover'] ?? 'music' };
}

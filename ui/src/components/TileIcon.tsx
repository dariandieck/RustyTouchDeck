import { useState } from 'react';
import { initials, placeholderColor } from '../icon';
import type { Tile } from '../types';

/**
 * The picture of a button: uploaded image, generated placeholder or emoji.
 * The frame is fixed in the middle of the tile and clips its content; scale and
 * offset only move the content inside the frame (like cropping).
 */
export function TileIcon({ tile, fallbackLabel }: { tile: Tile; fallbackLabel?: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  const inner = {
    transform: `translate(${tile.iconX ?? 0}%, ${tile.iconY ?? 0}%) scale(${tile.iconScale ?? 1})`,
  };

  let content;
  let frameClass = 'tile-icon';
  let frameStyle: React.CSSProperties | undefined;
  if (tile.iconMode === 'emoji') {
    content = <span className="icon-emoji">{tile.icon}</span>;
  } else if (tile.image && broken !== tile.image) {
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

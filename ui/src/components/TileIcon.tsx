import { useState } from 'react';
import { initials, placeholderColor } from '../icon';
import type { Tile } from '../types';

/**
 * The picture of a button: uploaded image, generated placeholder or emoji.
 * All three fill the same square box, so they look equally large.
 */
export function TileIcon({ tile, fallbackLabel }: { tile: Tile; fallbackLabel?: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  const style = {
    transform: `translate(${tile.iconX ?? 0}%, ${tile.iconY ?? 0}%) scale(${tile.iconScale ?? 1})`,
  };

  let content;
  if (tile.iconMode === 'emoji') {
    content = <span className="icon-emoji">{tile.icon}</span>;
  } else if (tile.image && broken !== tile.image) {
    content = <img className="icon-img" src={tile.image} alt="" draggable={false} onError={() => setBroken(tile.image!)} />;
  } else {
    content = (
      <span className="icon-placeholder" style={{ background: placeholderColor(tile) }}>
        {initials(tile.label || fallbackLabel || '')}
      </span>
    );
  }

  return (
    <span className="tile-icon">
      <span className="tile-icon-inner" style={style}>
        {content}
      </span>
    </span>
  );
}

import { api } from './api';
import { isLayout } from './layout';
import type { Layout } from './types';

/** A downloaded layout: the layout plus its stored images as data URLs, keyed by server path. */
type LayoutFile = Layout & { images?: Record<string, string> };

const LOCAL_IMAGE = '/api/images/';

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * The layout as file content with every stored image embedded, so the file alone is a
 * complete backup (data folder deleted, new PC). Images that can't be read are left out.
 */
export async function layoutFile(layout: Layout): Promise<string> {
  const paths = new Set(layout.pages.flatMap((p) => p.tiles.map((t) => t.image)).filter((p): p is string => !!p?.startsWith(LOCAL_IMAGE)));
  const images: Record<string, string> = {};
  for (const path of paths) {
    try {
      const res = await fetch(path, { credentials: 'same-origin' });
      if (res.ok) images[path] = await toDataUrl(await res.blob());
    } catch {
      // Missing on the PC: the tile keeps its path and falls back to the placeholder.
    }
  }
  const file: LayoutFile = Object.keys(images).length ? { ...layout, images } : layout;
  return JSON.stringify(file, null, 2);
}

/** Parses layout JSON; embedded images are stored on the PC again and the tiles point to them. */
export async function readLayoutFile(json: string): Promise<Layout> {
  const parsed = JSON.parse(json) as LayoutFile;
  if (!isLayout(parsed)) throw new Error('Not a valid layout');
  const { images, ...layout } = parsed;
  if (!images) return layout;
  const moved = new Map<string, string>();
  for (const [path, data] of Object.entries(images)) {
    moved.set(path, (await api.uploadImage(data)).url);
  }
  return {
    ...layout,
    pages: layout.pages.map((p) => ({
      ...p,
      tiles: p.tiles.map((t) => (t.image && moved.has(t.image) ? { ...t, image: moved.get(t.image) } : t)),
    })),
  };
}

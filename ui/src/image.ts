/**
 * Images are scaled down in the browser before upload, so the PC only stores and
 * serves small files and the tablet doesn't decode huge photos.
 */

import { api } from './api';

const MAX_SIDE = 512;

/** Path prefix of images stored on the PC. */
export const LOCAL_IMAGE = '/api/images/';

export function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function load(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Not a readable image'));
    img.src = src;
  });
}

/** Returns a data URL (WebP if the browser can encode it, otherwise PNG). */
export async function normalizeImage(blob: Blob): Promise<string> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await load(url);
    const w = img.naturalWidth || MAX_SIDE;
    const h = img.naturalHeight || MAX_SIDE;
    // Vector graphics have no real pixel size, so render them at full resolution.
    const scale = blob.type === 'image/svg+xml' ? MAX_SIDE / Math.max(w, h) : Math.min(1, MAX_SIDE / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas not available');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const webp = canvas.toDataURL('image/webp', 0.9);
    return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Scales an image and stores it on the PC; returns its server path. */
export async function storeImage(blob: Blob): Promise<string> {
  return (await api.uploadImage(await normalizeImage(blob))).url;
}

/** Downloads a web image through the PC and stores it there. */
export async function storeImageFromUrl(url: string): Promise<string> {
  return storeImage(await api.fetchImage(url));
}

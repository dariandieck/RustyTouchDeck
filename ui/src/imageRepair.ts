import { createContext } from 'react';
import type { Tile } from './types';

/**
 * Reports a tile whose image is gone (e.g. data folder deleted, new PC) but whose web
 * address is known; the deck downloads it again and updates the layout.
 */
export const ImageRepairContext = createContext<(tile: Tile) => void>(() => {});

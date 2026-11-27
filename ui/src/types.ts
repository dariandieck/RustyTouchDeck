/** Action as the server expects it in `src/actions/mod.rs`: `type` + parameters. */
export type Action = { type: string; [key: string]: unknown };

export type TileKind = 'button' | 'slider';
export type SliderBinding = 'volume';
export type Span = 1 | 2;

export interface Tile {
  id: string;
  kind: TileKind;
  label: string;
  icon: string;
  color: string;
  w: Span;
  h: Span;
  action?: Action;
  slider?: SliderBinding;
}

export type PageKind = 'grid' | 'clipboard';

export interface Page {
  id: string;
  name: string;
  kind: PageKind;
  columns: number;
  tiles: Tile[];
}

export interface Layout {
  version: 1;
  pages: Page[];
}

export interface AudioState {
  volume: number;
  muted: boolean;
  mic_muted: boolean | null;
  output: string | null;
}

export interface CatalogAction {
  id: string;
  name: string;
  icon: string | null;
  kind: 'program' | 'open' | 'script';
}

export interface AudioDevice {
  id: string;
  name: string;
  default: boolean;
}

export interface Catalog {
  actions: CatalogAction[];
  outputs: AudioDevice[];
}

export interface RgbEffect {
  id: string;
  name: string;
}

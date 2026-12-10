/** Action as the server expects it in `src/actions/mod.rs`: `type` + parameters. */
export type Action = { type: string; [key: string]: unknown };

/** Text-mode content: own text or build info of the server (GET /api/info). */
/** Legacy: build info chosen per tile; now `<<key>>` tokens in `text` (see appInfo.ts). */
export type TextSource = 'custom' | 'version' | 'commit' | 'message';

export interface AppInfo {
  version: string;
  /** Short hash; `*` appended when built with uncommitted changes. */
  commit: string;
  message: string;
}

export type TileKind = 'button' | 'slider';
export type SliderBinding = 'volume' | 'brightness';
export type Span = 1 | 2 | 3 | 4;
/** What a button shows as its picture. Missing = 'image' (falls back to a placeholder). 'app': the app's own icon (mixer rows, where it is the default). */
export type IconMode = 'image' | 'emoji' | 'svg' | 'text' | 'live' | 'app';

/** Pictures that follow the PC: cover of the playing track. */
export type LiveImage = 'media_cover';

export interface Tile {
  id: string;
  kind: TileKind;
  label: string;
  /** Emoji or short text, shown in emoji mode (and on sliders). */
  icon: string;
  iconMode?: IconMode;
  /** Name of a built-in icon (`ui/src/svgIcons.ts`), shown in svg mode. */
  svg?: string;
  /** Shown in text mode; `<<key>>` tokens are replaced by values (appInfo.ts). The font shrinks to fit, then it is cut with an ellipsis. */
  text?: string;
  /** Legacy, read only (see tileText in appInfo.ts). */
  textSource?: TextSource;
  /** Server path of an uploaded image (`/api/images/<name>`). */
  image?: string;
  /** Web address the image was loaded from; a missing local copy is downloaded again from here. */
  imageUrl?: string;
  /** Shown in live mode. */
  live?: LiveImage;
  /** Fine-tuning of the picture: scale factor and offset in % of the icon box. */
  iconScale?: number;
  iconX?: number;
  iconY?: number;
  /** Space between picture and button edge in % of the default (missing = 100, 0 = picture reaches the edge). */
  iconPadding?: number;
  /** Every color of a tile can also be a rainbow (rainbow.ts). */
  color: string;
  /** Border color while a toggle is active (e.g. muted). Missing = accent color. */
  activeColor?: string;
  /** Picture shows the system state: speaker for the volume (volume slider, mute toggle) or mic on/off (mic toggle). */
  iconFollowsSystem?: boolean;
  /** Legacy name of `iconFollowsSystem`, read only. */
  iconFollowsVolume?: boolean;
  /** Color of an SVG or text picture. Missing = white. */
  iconColor?: string;
  /** Fill color of a slider tile. Missing = accent color. */
  fillColor?: string;
  w: Span;
  h: Span;
  action?: Action;
  slider?: SliderBinding;
  /** Mixer pages: the app whose row this tile styles ("master", "system" or the exe name). */
  app?: string;
  /** Mixer row not shown outside edit mode. */
  hidden?: boolean;
}

export type PageKind = 'grid' | 'clipboard' | 'mixer';

export interface Page {
  id: string;
  name: string;
  kind: PageKind;
  /** Columns in landscape orientation. */
  columns: number;
  /** Columns in portrait orientation. Missing = derived from `columns`. */
  columnsPortrait?: number;
  tiles: Tile[];
}

export interface Layout {
  version: 1;
  /** Shown in the layout list. Missing = the file name. */
  name?: string;
  pages: Page[];
  /** Space between the tiles and the screen edges in px, for all pages. Missing = DEFAULT_EDGE. */
  edge?: number;
  /** Space between tiles in % of the tile size, so it scales with it. Missing = DEFAULT_SPACING. */
  spacing?: number;
  /** Tiles centered vertically on every page. Missing = top. */
  center?: boolean;
}

/** Entry of the layout list (`GET /api/layouts`). */
export interface LayoutInfo {
  id: string;
  name: string;
}

export interface AudioState {
  volume: number;
  muted: boolean;
  mic_muted: boolean | null;
  output: string | null;
  /** SignalRGB, only when asked for (`?rgb`). */
  rgb?: RgbState | null;
  /** What Windows reports as playing, only when asked for (`?media`); null = nothing. */
  media?: MediaInfo | null;
  /** Key of the current track's cover (`?cover`), part of its image URL. */
  media_cover?: string | null;
  /** Soundboard sounds playing now (`?sounds`, and in action replies once a sound played). */
  sounds?: PlayingSound[] | null;
}

export interface PlayingSound {
  name: string;
  /** Until the end, when the file tells its length. */
  left_ms: number | null;
}

/** An app in the volume mixer (`GET /api/mixer`). */
export interface MixerApp {
  /** Lowercase exe file name, or "system" for system sounds. */
  id: string;
  name: string;
  /** 0–100, relative to the device volume. */
  volume: number;
  muted: boolean;
}

export interface MixerState {
  device: AudioState;
  apps: MixerApp[];
}

export interface MediaInfo {
  title: string;
  artist: string;
  /** Empty when the player reports none. */
  album: string;
}

export interface RgbState {
  /** Config entry (with parameters) a button applied last. */
  effect: string | null;
}

/** Server state plus this device's own screen settings, for active borders and sliders. */
export interface DeckState extends AudioState {
  brightness: number;
  keepAwake: boolean;
}

export interface CatalogAction {
  id: string;
  name: string;
  kind: 'program' | 'open' | 'script';
  /** Not allowed by `allowed_actions` in config.toml. */
  blocked?: boolean;
}

export interface AudioDevice {
  id: string;
  name: string;
  default: boolean;
}

export interface Catalog {
  actions: CatalogAction[];
  outputs: AudioDevice[];
  /** SignalRGB effects from config.toml. */
  effects: string[];
  /** Action types `allowed_actions` in config.toml doesn't allow. */
  blocked?: string[];
}

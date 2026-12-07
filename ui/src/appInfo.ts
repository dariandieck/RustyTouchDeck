import { useEffect, useState } from 'react';
import { api } from './api';
import type { AppInfo, AudioState, Layout, Tile } from './types';

let cached: Promise<AppInfo> | null = null;

/** Version and git commit of the running server build; fetched once per page load. */
export function useAppInfo(enabled = true): AppInfo | null {
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => {
    if (!enabled) return;
    cached ??= api.info().catch((e) => {
      cached = null;
      throw e;
    });
    let active = true;
    cached.then((i) => active && setInfo(i)).catch(() => {});
    return () => {
      active = false;
    };
  }, [enabled]);
  return info;
}

/** Live sources the state poll asks for only while the shown layout uses them. */
export type LiveSource = 'rgb' | 'media' | 'sounds' | 'cover';

type Variable = { key: string; label: string } & (
  | { value: (i: AppInfo) => string; source?: undefined }
  | { live: (s: AudioState) => string | null | undefined; source: LiveSource }
);

/** Values that can be inserted into a text picture as `<<key>>`. */
export const VARIABLES: Variable[] = [
  { key: 'version', label: 'App version', value: (i) => i.version },
  { key: 'commit_hash', label: 'Commit hash', value: (i) => i.commit },
  { key: 'commit_message', label: 'Commit message', value: (i) => i.message },
  { key: 'rgb_effect', label: 'RGB effect', source: 'rgb', live: (s) => s.rgb?.effect },
  { key: 'media_title', label: 'Media title', source: 'media', live: (s) => s.media?.title },
  { key: 'media_artist', label: 'Media artist', source: 'media', live: (s) => s.media?.artist },
  { key: 'media_album', label: 'Media album', source: 'media', live: (s) => s.media?.album },
];

/** Live sources a layout needs: text values and slider bindings. */
export function liveSources(layout: Layout): LiveSource[] {
  const used = new Set<LiveSource>();
  for (const tile of layout.pages.flatMap((p) => p.tiles)) {
    if (tile.kind === 'slider' && tile.slider === 'rgb_brightness') used.add('rgb');
    if (tile.action?.type === 'sound.play') used.add('sounds');
    if (tile.action?.type === 'rgb.apply_effect') used.add('rgb');
    if (tile.iconMode === 'live') used.add(tile.live === 'rgb_effect' ? 'rgb' : 'cover');
    if (tile.iconMode !== 'text') continue;
    for (const m of tileText(tile).matchAll(TOKEN)) {
      const source = VARIABLES.find((v) => v.key === m[1])?.source;
      if (source) used.add(source);
    }
  }
  return [...used].sort();
}

const TOKEN = /<<(\w+)>>/g;

/** `[start, end]` of every known `<<key>>` token in the text. */
export function tokenRanges(text: string): [number, number][] {
  return Array.from(text.matchAll(TOKEN))
    .filter((m) => VARIABLES.some((v) => v.key === m[1]))
    .map((m) => [m.index, m.index + m[0].length]);
}

/** Whether the text uses a build value (fetched once from /api/info). */
export function hasBuildVariable(text: string): boolean {
  return Array.from(text.matchAll(TOKEN)).some((m) => VARIABLES.some((v) => v.key === m[1] && !v.source));
}

/** Replaces known `<<key>>` tokens; unknown ones stay as typed. Missing live values are empty. */
export function expandVariables(text: string, info: AppInfo | null, state: AudioState | null): string {
  return text.replace(TOKEN, (token, key: string) => {
    const v = VARIABLES.find((x) => x.key === key);
    if (!v) return token;
    if (v.source) return state ? (v.live(state) ?? '') : '…';
    return info ? v.value(info) : '…';
  });
}

/** Older layouts stored the build info as `textSource` instead of a token in `text`. */
const LEGACY: Record<string, string> = { version: 'v<<version>>', commit: '<<commit_hash>>', message: '<<commit_message>>' };

export function tileText(tile: Tile): string {
  return (tile.textSource && LEGACY[tile.textSource]) || tile.text || '';
}

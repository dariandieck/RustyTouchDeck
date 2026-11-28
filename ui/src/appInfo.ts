import { useEffect, useState } from 'react';
import { api } from './api';
import type { AppInfo, Tile } from './types';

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

/** Values that can be inserted into a text picture as `<<key>>`. */
export const VARIABLES: { key: string; label: string; value: (i: AppInfo) => string }[] = [
  { key: 'version', label: 'App version', value: (i) => i.version },
  { key: 'commit_hash', label: 'Commit hash', value: (i) => i.commit },
  { key: 'commit_message', label: 'Commit message', value: (i) => i.message },
];

const TOKEN = /<<(\w+)>>/g;

/** `[start, end]` of every known `<<key>>` token in the text. */
export function tokenRanges(text: string): [number, number][] {
  return Array.from(text.matchAll(TOKEN))
    .filter((m) => VARIABLES.some((v) => v.key === m[1]))
    .map((m) => [m.index, m.index + m[0].length]);
}

export function hasVariable(text: string): boolean {
  return tokenRanges(text).length > 0;
}

/** Replaces known `<<key>>` tokens; unknown ones stay as typed. */
export function expandVariables(text: string, info: AppInfo | null): string {
  return text.replace(TOKEN, (token, key: string) => {
    const v = VARIABLES.find((x) => x.key === key);
    return v ? (info ? v.value(info) : '…') : token;
  });
}

/** Older layouts stored the build info as `textSource` instead of a token in `text`. */
const LEGACY: Record<string, string> = { version: 'v<<version>>', commit: '<<commit_hash>>', message: '<<commit_message>>' };

export function tileText(tile: Tile): string {
  return (tile.textSource && LEGACY[tile.textSource]) || tile.text || '';
}

import { useEffect, useState } from 'react';
import { api } from './api';
import type { AppInfo, TextSource } from './types';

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

export const TEXT_SOURCES: { value: TextSource; label: string }[] = [
  { value: 'custom', label: 'Custom text' },
  { value: 'version', label: 'App version' },
  { value: 'commit', label: 'Commit hash' },
  { value: 'message', label: 'Commit message' },
];

export function infoText(info: AppInfo | null, source: TextSource): string {
  if (!info || source === 'custom') return '';
  return source === 'version' ? `v${info.version}` : info[source];
}

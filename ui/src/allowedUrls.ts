/** Address as the server checks it; null when it wouldn't open it at all. */
function normalized(input: string): string | null {
  const text = input.trim();
  try {
    const url = new URL(text.includes('://') ? text : `https://${text}`);
    return /^https?:$/.test(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * Whether `allowed_urls` in config.toml covers the address, only to show the lock in the
 * editor. The server decides with the same rules (`url_allowed` in src/actions/process.rs).
 */
export function urlAllowed(input: string, patterns: string[]): boolean {
  const url = normalized(input);
  if (!url) return false;
  return patterns.some((pattern) => {
    const p = pattern.trim();
    if (!p.endsWith('*')) return normalized(p) === url;
    const start = p.slice(0, -1);
    if (!start) return true;
    if (start.endsWith('://')) return url.startsWith(start.toLowerCase());
    const prefix = normalized(start);
    return !!prefix && url.startsWith(prefix);
  });
}

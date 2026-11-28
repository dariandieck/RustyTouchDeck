/** Browser/device helpers: fullscreen, home-screen app detection, cache-busting reload. */

type WebkitDocument = Document & {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void;
};
type WebkitElement = HTMLElement & { webkitRequestFullscreen?: () => void };

const doc = document as WebkitDocument;

/** True when started from the home screen (no browser UI, already "fullscreen"). */
export function isStandalone(): boolean {
  return (
    matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** iPhone Safari has no element fullscreen; there the home-screen app is the only way. */
export function canFullscreen(): boolean {
  return !isStandalone() && !!(doc.fullscreenEnabled || doc.webkitFullscreenEnabled);
}

export function toggleFullscreen(): Promise<void> {
  if (doc.fullscreenElement || doc.webkitFullscreenElement) {
    if (doc.exitFullscreen) return doc.exitFullscreen();
    doc.webkitExitFullscreen?.();
    return Promise.resolve();
  }
  const el = document.documentElement as WebkitElement;
  if (el.requestFullscreen) return el.requestFullscreen();
  el.webkitRequestFullscreen?.();
  return Promise.resolve();
}

const RELOAD_PARAM = 'r';

/**
 * Loads the UI fresh from the server. Home-screen apps on iOS have no reload button and
 * cache aggressively, so the page is refetched and opened under a unique URL.
 */
export async function hardReload(): Promise<void> {
  try {
    await fetch('/', { cache: 'reload' });
  } catch {
    /* offline: the navigation below shows the error */
  }
  location.replace(`/?${RELOAD_PARAM}=${Date.now().toString(36)}`);
}

/** Removes the cache-busting parameter again so it doesn't stick in the address. */
export function cleanReloadParam(): void {
  const url = new URL(location.href);
  if (url.searchParams.has(RELOAD_PARAM)) {
    url.searchParams.delete(RELOAD_PARAM);
    history.replaceState(null, '', url.pathname + url.search + url.hash);
  }
}

const ios = (navigator as Navigator & { standalone?: boolean }).standalone === true;

/**
 * iOS home-screen apps (viewport-fit=cover + black-translucent status bar) report a window
 * height shorter than the screen on some iOS versions, mostly in portrait; the page then
 * ends above the bottom edge and the bottom bar sits too high. There the app always covers
 * the whole screen, so the screen height is the right page height.
 */
export function fitStandaloneHeight() {
  if (!ios) return;
  const apply = () => {
    const portrait = matchMedia('(orientation: portrait)').matches;
    // iOS reports screen size in portrait terms, independent of rotation.
    const full = portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
    const height = Math.max(full, window.innerHeight);
    document.documentElement.style.setProperty('--app-height', `${height}px`);
  };
  apply();
  window.addEventListener('resize', apply);
  window.addEventListener('orientationchange', () => setTimeout(apply, 300));
}

/** Viewport numbers for diagnosing layout problems on a device (shown in the Global UI sheet). */
export function viewportInfo(): string {
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.appendChild(probe);
  const s = getComputedStyle(probe);
  const insets = [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map((v) => parseFloat(v)).join('/');
  probe.remove();
  const root = document.getElementById('root');
  return [
    `inner ${window.innerWidth}×${window.innerHeight}`,
    `screen ${screen.width}×${screen.height}`,
    `root ${root?.clientHeight}`,
    `vv ${Math.round(window.visualViewport?.height ?? 0)}`,
    `insets ${insets}`,
    ios ? 'standalone' : 'browser',
  ].join(' · ');
}

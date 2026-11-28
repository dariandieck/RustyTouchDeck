import { useEffect } from 'react';

/** Wake Lock API: only in secure contexts (HTTPS or localhost); iOS 16.4+, home-screen apps from iOS 18.4. */
export const wakeLockSupported = () => window.isSecureContext && 'wakeLock' in navigator;

/**
 * Keeps the screen on while the page is visible. The browser drops the lock whenever
 * the page is hidden, so it is requested again on every return.
 */
export function useWakeLock(enabled: boolean) {
  useEffect(() => {
    if (!enabled || !wakeLockSupported()) return;
    let lock: WakeLockSentinel | null = null;
    let active = true;
    const acquire = async () => {
      if (document.hidden || (lock && !lock.released)) return;
      try {
        const next = await navigator.wakeLock.request('screen');
        if (active) lock = next;
        else void next.release();
      } catch {
        /* denied, e.g. low battery mode */
      }
    };
    void acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', acquire);
      void lock?.release();
    };
  }, [enabled]);
}

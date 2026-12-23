/** Saves the web app on the device so it opens with no connection (public/sw.js). */
export function startOffline(): void {
  if (__DEV__ || !('serviceWorker' in navigator)) return;
  const register = () => {
    // Private windows and locked-down browsers may refuse; the app works without it.
    navigator.serviceWorker.register('/sw.js').catch((e: unknown) => console.warn('[halaqa] the app will not open offline', e));
  };
  // After the first screen is up: downloading the rest must not slow it down.
  if ('requestIdleCallback' in window) window.requestIdleCallback(register, { timeout: 4000 });
  else setTimeout(register, 1500);
}

import { Platform } from 'react-native';

/** Sync server (Cloudflare Worker + Durable Objects). Override with EXPO_PUBLIC_SYNC_HOST. */
export const SYNC_HOST = process.env.EXPO_PUBLIC_SYNC_HOST ?? 'halaqa-sync.fourat750.workers.dev';

/** Public web app, used to build invite links that open anywhere. */
export const WEB_BASE = process.env.EXPO_PUBLIC_WEB_BASE ?? 'https://halaqa-notes.fourat750.workers.dev';

/**
 * On the web, `?profile=b` gives a tab its own local database and identity, so two
 * "devices" can be demoed side by side in one browser.
 */
export const PROFILE: string = (() => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return 'default';
  const fromUrl = new URLSearchParams(window.location.search).get('profile');
  const valid = fromUrl && /^[a-z0-9-]{1,24}$/i.test(fromUrl) ? fromUrl : null;
  try {
    if (valid) window.sessionStorage.setItem('halaqa-profile', valid);
    return valid ?? window.sessionStorage.getItem('halaqa-profile') ?? 'default';
  } catch {
    // Blocked storage throws on access; this runs at import, where a throw would leave a blank page.
    return valid ?? 'default';
  }
})();

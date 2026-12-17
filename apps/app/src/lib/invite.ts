import { parseInvite, parseRecovery, type Invite } from '@halaqa/core';

type RouteParams = Record<string, string | string[] | undefined>;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * Where an invite can arrive from:
 *   web:      https://…/join#k=SECRET&n=NAME (read from location.href)
 *   Android:  the same App Link; expo-router puts the fragment in params['#']
 *   legacy:   ?k=…&n=… query parameters
 */
export function inviteFromRoute(params: RouteParams, href?: string): Invite | null {
  if (href?.includes('#')) {
    const fromHref = parseInvite(href);
    if (fromHref) return fromHref;
  }
  const hash = first(params['#']);
  if (hash) {
    const fromHash = parseInvite(`#${hash.replace(/^#/, '')}`);
    if (fromHash) return fromHash;
  }
  const k = first(params.k);
  if (k) return parseInvite(`?k=${encodeURIComponent(k)}&n=${encodeURIComponent(first(params.n) ?? '')}`);
  return null;
}

/** Same sources for a recovery link (…/restore#p=SECRET). */
export function recoveryFromRoute(params: RouteParams, href?: string): string | null {
  if (href?.includes('#')) {
    const fromHref = parseRecovery(href);
    if (fromHref) return fromHref;
  }
  const hash = first(params['#']);
  if (hash) return parseRecovery(`#${hash.replace(/^#/, '')}`);
  const p = first(params.p);
  return p ? parseRecovery(p) : null;
}

/** Keep secrets out of browser history once they have been read. */
export function scrubLocationHash(): void {
  if (typeof window !== 'undefined' && window.location?.hash) window.history.replaceState(null, '', window.location.pathname);
}

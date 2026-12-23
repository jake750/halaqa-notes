/*
 * Keeps the web app on the device, so it opens with no connection (the notes already live in
 * IndexedDB). There is no list of files to keep in step with a build: the page names its
 * scripts, and each script names the ones it loads later.
 *
 *  - Pages:  the network first, so a new release shows at the next visit; the saved page when
 *            there is no answer within a few seconds.
 *  - Files:  the saved copy first. Their names change with their content, so a copy never
 *            goes stale.
 *  - A new release is saved completely before it replaces the old one. Losing the connection
 *    halfway leaves the previous version working.
 */
const CACHE = 'halaqa-1';
const PAGE = '/index.html';
const PATIENCE_MS = 3500;
/** Files that never change once published. */
const FILE = /^\/(?:_expo\/static|assets|fonts)\//;

const isPage = (res) => res.ok && (res.headers.get('content-type') || '').includes('text/html');
/** The host answers unknown paths with the page itself; that must never be saved as a script. */
const isFile = (res) => res.ok && !(res.headers.get('content-type') || '').includes('text/html');

/** Every file a page or script mentions. */
function mentioned(text) {
  const found = new Set();
  for (const [, path] of text.matchAll(/["'(](\/(?:_expo\/static|assets|fonts|icons)\/[^"'()\s\\]+?\.\w+)["')]/g)) found.add(path);
  return found;
}

/** Save everything the page needs, following scripts to the ones they load. Returns the paths. */
async function saveFiles(cache, html) {
  const seen = new Set();
  let next = [...mentioned(html)];
  while (next.length > 0) {
    const batch = next.filter((path) => !seen.has(path));
    batch.forEach((path) => seen.add(path));
    const more = await Promise.all(
      batch.map(async (path) => {
        let res = await cache.match(path);
        if (!res) {
          res = await fetch(path);
          if (!isFile(res)) throw new Error(`${path}: ${res.status}`);
          await cache.put(path, res.clone());
        }
        return /\.(?:js|css)$/.test(path) ? [...mentioned(await res.text())] : [];
      }),
    );
    next = more.flat();
  }
  return seen;
}

let saving = null;

/** Make this page, with all its files, the version that opens offline. */
function savePage(res) {
  saving ??= (async () => {
    const cache = await caches.open(CACHE);
    const html = await res.clone().text();
    const old = await cache.match(PAGE);
    const before = old ? await old.text() : null;
    if (before === html) return;
    const files = await saveFiles(cache, html);
    await cache.put(PAGE, res);
    // Open tabs may still load parts of the version they started with: keep that one too.
    const keep = new Set([...files, PAGE]);
    if (before) for (const path of await saveFiles(cache, before).catch(() => mentioned(before))) keep.add(path);
    for (const request of await cache.keys()) if (!keep.has(decodeURI(new URL(request.url).pathname))) await cache.delete(request);
  })().finally(() => {
    saving = null;
  });
  return saving;
}

async function page(event) {
  const saved = async () => (await caches.open(CACHE)).match(PAGE);
  // Ask the server even when the browser holds a copy: that copy may be the previous release.
  let kept;
  const fresh = fetch(event.request, { cache: 'no-cache' }).then((res) => {
    if (isPage(res)) kept = savePage(new Response(res.clone().body, { headers: { 'content-type': 'text/html; charset=utf-8' } }));
    return res;
  });
  // Said now, not when the answer comes: by then the saved page may be on screen and the browser
  // free to stop this worker in the middle of saving the new release.
  event.waitUntil(fresh.then(() => kept).catch(() => {}));
  const late = new Promise((resolve) => setTimeout(resolve, PATIENCE_MS)).then(saved);
  try {
    // A server error is no better than no server when there is a copy that works.
    const first = await Promise.race([fresh, late]);
    if (first && (first.ok || first.redirected || !(await saved()))) return first;
    return (await saved()) ?? (await fresh);
  } catch {
    return (await saved()) ?? Response.error();
  }
}

async function file(event) {
  const cache = await caches.open(CACHE);
  const path = decodeURI(new URL(event.request.url).pathname);
  const saved = await cache.match(path);
  if (saved) return saved;
  return fetch(event.request);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const res = await fetch(PAGE, { cache: 'no-cache' });
      if (!isPage(res)) throw new Error('no page to save');
      await savePage(new Response(res.body, { headers: { 'content-type': 'text/html; charset=utf-8' } }));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (name.startsWith('halaqa-') && name !== CACHE) await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') event.respondWith(page(event));
  else if (FILE.test(url.pathname) || url.pathname.startsWith('/icons/')) event.respondWith(file(event));
});

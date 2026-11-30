// Claimback static-shell cache. Same-origin GET only; no API/model responses, no tokens, no upload queue.
const CACHE = 'claimback-shell-v4';
self.addEventListener('install', (e) => {
  self.skipWaiting();
  // Precache the shell AND the hashed script/style assets it references so a returning visitor can load the app offline.
  e.waitUntil(caches.open(CACHE).then(async (c) => {
    const html = await (await fetch('/', { cache: 'no-store' })).text();
    const assets = [...new Set(html.match(/\/assets\/[^"']+\.(?:js|css)/g) ?? [])];
    await c.addAll(['/', ...assets]);
  }));
});
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return;
  const isDoc = e.request.mode === 'navigate' || u.pathname === '/' || u.pathname.endsWith('.html');
  if (isDoc) { // network-first so updates reach returning visitors; cached copy only when offline
    e.respondWith(fetch(e.request).then((r) => { if (r.ok && u.pathname === '/') { const c = r.clone(); caches.open(CACHE).then((x) => x.put('/', c)); } return r; }).catch(() => caches.match(e.request).then((h) => h || caches.match('/'))));
    return;
  }
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => { if (r.ok && (u.pathname.startsWith('/assets/') || u.pathname.startsWith('/examples/'))) { const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); } return r; })));
});

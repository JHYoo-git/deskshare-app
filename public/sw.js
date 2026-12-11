// 앱 화면(셸)은 캐시해 두고, 예약 데이터(/api)는 항상 서버에서 받아요.
const V = 'deskshare-v1';
const SHELL = ['/', '/app.css', '/app.js', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())) });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())) });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.pathname.startsWith('/api/')) return;
  if (u.origin !== location.origin) { // 글꼴: 한 번 받으면 캐시
    if (/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) e.respondWith(caches.open(V).then(async c => (await c.match(e.request)) || fetch(e.request).then(r => { c.put(e.request, r.clone()); return r })));
    return;
  }
  const req = e.request.mode === 'navigate' ? new Request('/') : e.request;
  // 네트워크 우선, 실패하면 캐시 (오프라인에서도 앱 화면은 열림)
  e.respondWith(fetch(req).then(r => { if (r.ok && !u.pathname.startsWith('/uploads/')) caches.open(V).then(c => c.put(req, r.clone())); return r })
    .catch(() => caches.match(req).then(r => r || caches.match('/'))));
});

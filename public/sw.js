// Only a generic offline page is cached. Never cache account pages, API responses, photos, or authentication.
const CACHE='tidy-offline-v1';
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.add('/offline.html')).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.mode==='navigate'&&new URL(e.request.url).origin===self.location.origin&&!/signin|signout|callback/.test(e.request.url)){e.respondWith(fetch(e.request).catch(()=>caches.match('/offline.html')));}});

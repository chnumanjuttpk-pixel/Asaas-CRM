const CACHE = 'crm-shell-v12';
const SHELL = ['./','./index.html','./style.css','./config.mjs','./app.mjs','./vault.mjs',
  './pdf.mjs','./documents-vendor.mjs','./spreadsheets-vendor.mjs','./scan-vendor.mjs','./core/workspace.mjs','./core/sales.mjs','./core/ledger.mjs','./core/sync.mjs',
  './manifest.webmanifest','./mark.svg','./icon-192.png','./icon-512.png'];
self.addEventListener('install',event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL))));
self.addEventListener('message',event => {
  if (event.data === 'activate-version') self.skipWaiting();
});
self.addEventListener('activate',event => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith('crm-shell-') && key !== CACHE) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(caches.match('./index.html').then(cached => cached ?? fetch(request)));
    return;
  }
  const path = new URL(request.url).pathname;
  const isShell = SHELL.some(file => new URL(file,self.registration.scope).pathname === path);
  if (isShell) event.respondWith(caches.match(request).then(cached => cached ?? fetch(request)));
});

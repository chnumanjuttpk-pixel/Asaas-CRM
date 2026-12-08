const CACHE = 'crm-shell-v19-asaas';
const SHELL = ['./','./index.html','./style.css','./config.mjs','./app.mjs','./vault.mjs',
  './pdf.mjs','./documents-vendor.mjs','./spreadsheets-vendor.mjs','./scan-vendor.mjs','./core/workspace.mjs','./core/sales.mjs','./core/ledger.mjs','./core/sync.mjs',
  './manifest.webmanifest','./mark.svg','./icon-192.png','./icon-512.png'];
const urls = new Map(SHELL.map(path=>{
  const url = new URL(path,self.registration.scope);
  return [url.pathname,url.href];
}));

self.addEventListener('install',event=>{
  event.waitUntil((async ()=>{
    const cache=await caches.open(CACHE);
    await cache.addAll([...urls.values()].map(url=>new Request(url,{cache:'reload'})));
  })());
});

self.addEventListener('message',event=>{
  if (event.data==='activate-version') event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate',event=>{
  event.waitUntil((async ()=>{
    for (const key of await caches.keys()) {
      if (key.startsWith('crm-shell-') && key!==CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch',event=>{
  const request=event.request;
  const url=new URL(request.url);
  if (request.method!=='GET'||url.origin!==self.location.origin) return;
  const asset=request.mode==='navigate'&&urls.has(url.pathname)?
    new URL('./index.html',self.registration.scope).href:urls.get(url.pathname);
  if (!asset) return;
  event.respondWith((async ()=>{
    const cache=await caches.open(CACHE);
    return (await cache.match(asset))??fetch(request);
  })());
});

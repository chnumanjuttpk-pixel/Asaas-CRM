const CACHE = 'crm-shell-v51-asaas-chat-password';
const SHELL = ['./','./index.html','./style.css','./config.mjs','./app.mjs','./vault.mjs','./staff-chat.mjs','./world-chat.mjs','./staff-call.mjs','./movable-bubble.mjs',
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

const phoneRoutes = {lead:'leads',followup:'followups',chat:'staffChat',test:'dashboard'};

self.addEventListener('push',event=>{
  let message;
  try {message=event.data?.json();}
  catch {return;}
  if (!message||!Object.hasOwn(phoneRoutes,message.kind)) return;
  const icon=new URL('./icon-192.png',self.registration.scope).href;
  event.waitUntil(self.registration.showNotification('Asaas · '+message.title,{
    body:message.body,icon,tag:'asaas-'+message.kind,data:{kind:message.kind}
  }));
});

self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const kind=event.notification.data?.kind;
  const target=new URL(self.registration.scope);
  target.hash=Object.hasOwn(phoneRoutes,kind)?phoneRoutes[kind]:'dashboard';
  event.waitUntil((async ()=>{
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const existing=windows.find(client=>new URL(client.url).origin===target.origin&&new URL(client.url).pathname===target.pathname);
    if (existing) {
      const navigated=await existing.navigate(target.href);
      if (navigated) await navigated.focus();
    } else await self.clients.openWindow(target.href);
  })());
});

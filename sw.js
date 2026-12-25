const cacheName='qr-link-pwa-3';
const files=['./','index.html','app.js','app.webmanifest','style.css','jsQR.js','icon180.png','icon192.png','icon512.png'];
self.addEventListener('install',event=>event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(files)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('qr-link-pwa-')&&k!==cacheName).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
  if(event.request.method==='GET'&&event.request.url.startsWith(self.registration.scope))
    event.respondWith(caches.open(cacheName).then(cache=>cache.match(event.request,{ignoreSearch:true})).then(hit=>hit||fetch(event.request)));
});

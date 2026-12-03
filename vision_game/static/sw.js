const CACHE='mickeys-vision-shell-v2';
const ROOT='/vision/';
const CORE=[ROOT,ROOT+'static/app.css',ROOT+'static/app.js',ROOT+'static/manifest.webmanifest',ROOT+'static/icon-180.png',ROOT+'static/icon-192.png',ROOT+'static/icon-512.png'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(CORE)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('mickeys-vision-shell-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
 const u=new URL(event.request.url);
 if(u.origin!==location.origin||!u.pathname.startsWith(ROOT)||u.pathname.startsWith(ROOT+'api/')||event.request.method!=='GET')return;
 if(event.request.mode==='navigate')event.respondWith(fetch(event.request).then(async response=>{const cache=await caches.open(CACHE);if(response.ok){await cache.put(ROOT,response.clone());return response;}return await cache.match(ROOT)||response;}).catch(()=>caches.match(ROOT)));
 else if(u.pathname.startsWith(ROOT+'static/'))event.respondWith(caches.match(event.request).then(cached=>cached||fetch(event.request)));
});

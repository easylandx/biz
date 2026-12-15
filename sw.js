const C="bizpro-v1";
self.addEventListener("install",e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(["./","index.html"])))});
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n!==C).map(n=>caches.delete(n))))));
self.addEventListener("fetch",e=>{if(e.request.method==="GET"&&e.request.url.startsWith(self.location.origin))e.respondWith(fetch(e.request).catch(()=>caches.match(e.request)))});
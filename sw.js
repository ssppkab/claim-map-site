// App shell and claim data work without signal; map pieces come from the saved area when offline.
const V='cm-v4', SHELL=['./','index.html','app.js','more.js','sheetedit.js','manifest.json','lib/leaflet.js','lib/leaflet.css','icon180.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(SHELL)));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('cm-v')&&k!==V).map(k=>caches.delete(k)))));self.clients.claim()});
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url); if(e.request.method!=='GET')return;
  if(u.origin===location.origin){ // network first, so updates show; cache when offline
    e.respondWith(fetch(e.request).then(r=>{if(r.ok){const c=r.clone();caches.open(V).then(x=>x.put(e.request,c))}return r}).catch(()=>caches.match(e.request,{ignoreSearch:true})));
  } else { // map pieces: saved copy first
    e.respondWith(caches.match(e.request.url).then(r=>r||fetch(e.request)));
  }
});

const V='logistik-12',ISI=['./','index.html','gaya.css','app.js','mesin.js','jsqr.js','qr.js','jspdf.js','autotable.js','manifest.webmanifest','ikon-192.png'];
addEventListener('install',e=>e.waitUntil(caches.open(V).then(c=>c.addAll(ISI)).then(()=>skipWaiting())));
addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))).then(()=>clients.claim())));
// Halaman: jaringan dulu, salinan di HP kalau sinyal hilang. Data server tidak pernah disalin di sini.
addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.pathname.includes('/kelola')||!(u.origin===location.origin||u.hostname.startsWith('fonts.')))return;
  const a=u.hostname.startsWith('fonts.');e.respondWith((async()=>{const c=await caches.open(V),s=await c.match(e.request,{ignoreSearch:!a});if(a&&s)return s;try{const r=await Promise.race([fetch(e.request),new Promise((_,n)=>{if(s)setTimeout(n,4000)})]);if(r.ok||r.type==='opaque')c.put(e.request,r.clone());return r}catch{return s||Response.error()}})())});
addEventListener('push',e=>{let d={};try{d=e.data.json()}catch{}e.waitUntil(registration.showNotification(d.judul||'Lapangan Digital',{body:d.isi||'',icon:'ikon-192.png',badge:'ikon-192.png',vibrate:[200,100,200]}))});
addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(clients.matchAll({type:'window'}).then(w=>w[0]?w[0].focus():clients.openWindow('./#beranda')))});

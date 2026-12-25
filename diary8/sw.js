// แก้ไฟล์ใดในแอป ให้เปลี่ยนเลขรุ่นนี้ทุกครั้ง
const V='diary8-v1',FILES=["./", "manifest.webmanifest", "icon-192.png", "icon-512.png", "icon-180.png", "thai-400.woff2", "latin-400.woff2", "thai-600.woff2", "latin-600.woff2", "thai-700.woff2", "latin-700.woff2"];
self.addEventListener('install',e=>e.waitUntil(caches.open(V).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('diary8-')&&x!=V).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
if(e.request.method!='GET'||!e.request.url.startsWith(self.registration.scope))return;
e.respondWith(caches.open(V).then(c=>c.match(e.request.mode=='navigate'?'./':e.request,{ignoreSearch:true})).then(r=>r||fetch(e.request)));
});

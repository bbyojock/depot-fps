import { defineConfig } from 'vite';
import { readdirSync, writeFileSync } from 'node:fs';
export default defineConfig({
  base:'./',
  server:{proxy:{'/api':{target:'http://localhost:8787',ws:true}}},
  plugins:[{name:'offline-cache',apply:'build',closeBundle(){
    // precache every built file so bot matches work with no network at all
    const files=['./','./index.html',...readdirSync('dist/assets').map(f=>'./assets/'+f)];
    writeFileSync('dist/sw.js',`const C='depot-${Date.now()}',F=${JSON.stringify(files)};
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).pathname.includes('/api/'))return;
e.respondWith(fetch(e.request).catch(()=>caches.match(e.request,{ignoreSearch:true})));});`);
  }}],
  build:{target:'es2022',chunkSizeWarningLimit:900},
});

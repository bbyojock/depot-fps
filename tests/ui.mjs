// shipped build: no console hooks, shortcut blocking, armory purchase against the Worker
import { chromium } from 'playwright';
import assert from 'node:assert';
const b=await chromium.launch({executablePath:process.env.CHROME,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const p=await b.newPage({viewport:{width:1100,height:700}}); const errors=[]; p.on('pageerror',e=>errors.push(e.message));
await p.goto('http://localhost:8787'); await p.waitForFunction(()=>!document.getElementById('offline').disabled,null,{timeout:240000});
assert.equal(await p.evaluate(()=>typeof window.__game),'undefined','no console hooks in shipped build');
assert.equal(await p.evaluate(()=>!window.dispatchEvent(new KeyboardEvent('keydown',{code:'F12',key:'F12',cancelable:true,bubbles:true}))),true,'F12 default prevented');
await p.click('#armory'); await p.click('[data-gear="online"]:not([disabled])',{timeout:60000}); await p.click('#shop [data-tab="1"]');
await p.click('#shop [data-id="glock"]',{timeout:30000}); await p.waitForFunction(()=>document.getElementById('shop').textContent.includes('300 크레딧'),null,{timeout:30000});
await p.screenshot({path:'tests/out/shop.png',timeout:120000});
console.log('ui OK; errors:',errors.slice(0,4)); await b.close();

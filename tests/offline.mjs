// no Worker at all: menu must fall back to offline play, and the PWA cache must survive a dead network
import { chromium } from 'playwright';
import assert from 'node:assert';
const base='http://localhost:4173';
const b=await chromium.launch({executablePath:process.env.CHROME,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const ctx=await b.newContext({viewport:{width:640,height:360}}); const p=await ctx.newPage(); const errors=[]; p.on('pageerror',e=>errors.push(e.message));
await p.addInitScript(()=>localStorage.setItem('quality','medium'));
await p.goto(base); await p.waitForFunction(()=>window.__game,null,{timeout:180000});
assert(await p.isDisabled('#quick'),'online buttons disabled'); assert(await p.isEnabled('#offline'));
await p.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
await ctx.setOffline(true); await p.reload(); await p.waitForFunction(()=>window.__game,null,{timeout:180000});
await p.click('#offline'); await p.waitForFunction(()=>window.__game.state().phase==='live',null,{timeout:120000,polling:250});
console.log('network-off reload and bot match OK; draw calls',await p.evaluate(()=>window.__game.renderer.drawCalls),'errors',errors);
await b.close();

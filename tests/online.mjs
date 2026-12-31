// real browser client online: create room, bot fill, vote, map load, live, movement agrees with server
import { chromium } from 'playwright';
import assert from 'node:assert';
const b=await chromium.launch({executablePath:process.env.CHROME,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const p=await b.newPage({viewport:{width:960,height:540}}); const errors=[]; p.on('pageerror',e=>errors.push(e.message));
await p.goto('http://localhost:8787'); await p.waitForFunction(()=>window.__game,null,{timeout:240000});
await p.evaluate(()=>window.__game.startOnline({create:1}));
await p.waitForTimeout(3000); console.log(await p.evaluate(()=>JSON.stringify([window.__game.state().mode,window.__game.state().phase,window.__game.state().code,document.getElementById('status').textContent,document.getElementById('net').textContent])));
await p.evaluate(()=>window.__game.raw({t:'fill'})); await p.waitForTimeout(3000); console.log(await p.evaluate(()=>JSON.stringify([window.__game.state().phase,window.__game.state().views.length,window.__game.state().timer])));
await p.waitForFunction(()=>window.__game.state().phase==='vote',null,{timeout:60000,polling:200});
await p.evaluate(()=>window.__game.vote('desert'));
await p.waitForFunction(()=>window.__game.state().phase==='live',null,{timeout:200000,polling:300});
const s0=await p.evaluate(()=>window.__game.state()); console.log('map',s0.map,'loaded',await p.evaluate(()=>window.__game.loaded()));
await p.evaluate(()=>{window.__game.debug.autopilot=true;window.__game.input(1)}); await p.waitForTimeout(2000); await p.evaluate(()=>window.__game.input(0)); await p.waitForTimeout(1500);
const s=await p.evaluate(()=>window.__game.state()); const me=s.views.find(v=>v.id===s.myId);
const drift=Math.hypot(me.x-s.local.x,me.z-s.local.z); console.log('moved',Math.hypot(s.local.x-s0.local.x,s.local.z-s0.local.z).toFixed(1),'drift',drift.toFixed(3),'errors',errors);
await p.screenshot({path:'tests/out/online.png',timeout:120000});
await b.close();

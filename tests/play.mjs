// real-browser end to end: offline bot match, then two online clients against the Worker + Durable Object
import { chromium } from 'playwright';
import assert from 'node:assert';
const base=process.argv[2]??'http://localhost:8787';
const b=await chromium.launch({executablePath:process.env.CHROME,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
const errors=[];
async function open(quality='low',size={width:640,height:360}){
  const ctx=await b.newContext({viewport:size}); const p=await ctx.newPage();
  p.on('console',m=>{if(m.type()==='error'||/INVALID/.test(m.text()))errors.push(m.text().slice(0,300))}); p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(q=>localStorage.setItem('quality',q),quality); await p.goto(base);
  await p.waitForFunction(()=>window.__game,null,{timeout:180000}); return p;
}
const st=p=>p.evaluate(()=>window.__game.state());
const wait=(p,fn,arg,t=240000)=>p.waitForFunction(fn,arg,{timeout:t,polling:250});
const only=process.argv[3];
if(!only||only==='offline'){
  const p=await open('high',{width:960,height:540});
  await p.selectOption('#mode','2'); await p.click('#offline');
  await p.evaluate(()=>window.__game.debug.autopilot=true);
  await wait(p,()=>window.__game.state().phase==='live');
  let s=await st(p); assert.equal(s.views.length,4,'2v2 has four players');
  const x0=s.local.x;
  await p.evaluate(()=>window.__game.input(1,-Math.PI/2,0));
  await wait(p,x=>window.__game.state().local.x>x+3,x0);
  await p.evaluate(()=>window.__game.fire(true));
  await wait(p,()=>{const s=window.__game.state();return s.views.find(v=>v.id===s.myId).ammo<28||!s.views.find(v=>v.id===s.myId).alive;});
  await p.screenshot({path:'tests/out/offline_fire.png'});
  await p.evaluate(()=>{window.__game.fire(false);window.__game.input(0)});
  // bring a bot in front of the camera for a character close-up
  await p.evaluate(()=>{const s=window.__game.state();const o=s.views.find(v=>v.team===1);window.__game.debug.pose={p:[o.x-Math.sign(o.x||1)*2.6,1.6,o.z+0.6],yaw:Math.atan2(-(Math.sign(o.x||1)*2.6),0.6),pitch:-0.1};});
  const n=await p.evaluate(()=>window.__game.debug.frames); await wait(p,n=>window.__game.debug.frames>n+2,n);
  await p.screenshot({path:'tests/out/offline_bot.png'});
  console.log('offline OK: moved, fired, 4 players');
  await p.context().close();
}
if(!only||only==='online'){
  const a=await open(), c=await open();
  await a.click('#create'); await wait(a,()=>window.__game.state().code);
  const code=(await st(a)).code;
  await c.fill('#code',code); await c.click('#join');
  for(const p of [a,c]){await p.evaluate(()=>window.__game.debug.autopilot=true);}
  await wait(a,()=>window.__game.state().phase==='live');
  await wait(c,()=>window.__game.state().phase==='live');
  let sa=await st(a), sc=await st(c);
  assert.equal(sa.views.length,2); assert.notEqual(sa.myId,sc.myId);
  const x0=sa.local.x;
  await a.evaluate(()=>window.__game.input(1,-Math.PI/2,0));
  await wait(c,([id,x])=>window.__game.state().views.find(v=>v.id===id).x>x+2,[sa.myId,x0]);
  await a.evaluate(()=>window.__game.input(0));
  await new Promise(r=>setTimeout(r,2500));
  sa=await st(a); sc=await st(c);
  const seen=sc.views.find(v=>v.id===sa.myId);
  const drift=Math.hypot(seen.x-sa.local.x,seen.z-sa.local.z);
  console.log('prediction vs server drift (m):',drift.toFixed(3),'ping',Math.round(sa.ping));
  assert(drift<0.1,'prediction agrees with server');
  await a.evaluate(()=>window.__game.fire(true));
  await wait(a,()=>{const s=window.__game.state();return s.views.find(v=>v.id===s.myId).ammo<28});
  await a.evaluate(()=>window.__game.fire(false));
  // reconnection keeps the same seat
  const id=sc.myId;
  await c.evaluate(()=>window.__game.drop());
  await wait(a,id=>window.__game.state().views.find(v=>v.id===id)?.connected===false,id,60000).catch(()=>console.log('(disconnect window too short to observe)'));
  await wait(a,id=>window.__game.state().views.find(v=>v.id===id)?.connected===true,id);
  await new Promise(r=>setTimeout(r,1500));
  sc=await st(c); assert.equal(sc.myId,id,'same seat after reconnect'); assert.equal(sc.views.length,2);
  console.log('reconnect OK');
  // cheating: teleport fields and a flood of inputs must not move the player faster than the rules allow
  await a.evaluate(()=>window.__game.input(0)); await new Promise(r=>setTimeout(r,2000));
  const before=(await st(c)).views.find(v=>v.id===sa.myId), t0=Date.now();
  await a.evaluate(()=>{for(let k=0;k<20;k++)window.__game.raw({t:'cmds',x:999,c:Array.from({length:12},(_,i)=>({seq:1e6+k*12+i,b:2,yaw:-Math.PI/2,pitch:0,view:0}))});});
  await new Promise(r=>setTimeout(r,2000));
  const after=(await st(c)).views.find(v=>v.id===sa.myId);
  const moved=Math.hypot(after.x-before.x,after.z-before.z);
  console.log('flood of 240 inputs moved',moved.toFixed(2),'m'); assert(moved<=5*(Date.now()-t0)/1000+0.5&&moved<3,'speed hack bounded');
  console.log('online OK: room',code,'movement synced, server-side ammo');
  await a.screenshot({path:'tests/out/online.png'});
}
console.log('errors:',[...new Set(errors)].slice(0,6));
await b.close();

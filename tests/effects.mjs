// real offline match: own shadow, another player's shadow and reflection over a puddle
import { chromium } from 'playwright';
const b=await chromium.launch({executablePath:process.env.CHROME,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const p=await b.newPage({viewport:{width:960,height:540}}); const errors=[];
p.on('console',m=>{if(m.type()==='error'||/INVALID/.test(m.text()))errors.push(m.text().slice(0,400)+' '+(m.location().url??''))}); p.on('pageerror',e=>errors.push(e.message));
await p.addInitScript(()=>localStorage.setItem('quality','high'));
await p.goto(process.argv[2]??'http://localhost:4173'); await p.waitForFunction(()=>window.__game,null,{timeout:240000});
const frames=async(n=3)=>{const f=await p.evaluate(()=>window.__game.debug.frames);await p.waitForFunction(([f,n])=>window.__game.debug.frames>f+n,[f,n],{timeout:300000,polling:300});};
await p.evaluate(()=>window.__game.startOffline(1,'easy'));
await p.waitForFunction(()=>window.__game.state().phase==='vote',null,{timeout:120000});
await p.screenshot({path:'tests/out/vote.png',timeout:120000});
await p.evaluate(()=>window.__game.vote('town'));
await p.waitForFunction(()=>window.__game.state().phase==='live',null,{timeout:500000,polling:500});
const map=await p.evaluate(()=>window.__game.state().map); console.log('map',map);
// stand on a puddle; the bot waits on the other side of it
const place=(pitch)=>p.evaluate(pitch=>{const g=window.__game,m=g.match();m.timer=900;const pud=g.renderer.map.puddles[0];
  for(const q of m.players){q.hp=100000;q.bot=false;const me=q.id===g.state().myId;Object.assign(q,{x:pud[0]+(me?-1.4:1.4),z:pud[1],y:0,vx:0,vz:0,yaw:me?-Math.PI/2:Math.PI/2});}
  g.input(0,-Math.PI/2,pitch);},pitch);
for(const [name,pitch] of [['refl',-0.42],['self',-1.25]]){ await place(pitch); await frames(6); await place(pitch); await frames(3); await p.screenshot({path:`tests/out/fx_${name}.png`,timeout:120000}); }
console.log(await p.evaluate(()=>JSON.stringify({puddle:window.__game.renderer.map.puddles[0],local:window.__game.state().local,casters:window.__game.renderer.casters.map(c=>[c.x,c.y,c.z,c.w].map(v=>+v.toFixed(1)))})));
console.log('errors:',[...new Set(errors)].slice(0,6));
await b.close();

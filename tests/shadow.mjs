// dry ground: own shadow and another player's shadow, with and without bodies for comparison
import { chromium } from 'playwright';
const b=await chromium.launch({executablePath:process.env.CHROME,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const p=await b.newPage({viewport:{width:960,height:540}});
await p.addInitScript(()=>localStorage.setItem('quality','high'));
await p.goto(process.argv[2]??'http://localhost:4173'); await p.waitForFunction(()=>window.__game,null,{timeout:240000});
const frames=async(n=3)=>{const f=await p.evaluate(()=>window.__game.debug.frames);await p.waitForFunction(([f,n])=>window.__game.debug.frames>f+n,[f,n],{timeout:300000,polling:300});};
await p.evaluate(()=>window.__game.startOffline(1,'easy'));
await p.waitForFunction(()=>window.__game.state().phase==='vote',null,{timeout:120000});
await p.evaluate(()=>{const m=window.__game.match();m.pickMap=function(){this.useMap('desert');this.phase='load';this.timer=25;this.ready.clear();};});
await p.waitForFunction(()=>window.__game.state().phase==='live',null,{timeout:500000,polling:500});
console.log(await p.evaluate(()=>window.__game.state().map));
// shadows fall away from the sun, so look that way
const place=()=>p.evaluate(()=>{const g=window.__game,m=g.match(),s=g.renderer.map.sun;m.timer=900;const h=Math.hypot(s[0],s[2]),dx=s[2]/h,dz=-s[0]/h,yaw=Math.atan2(-dx,-dz);
  for(const q of m.players){q.hp=100000;q.bot=false;const me=q.id===g.state().myId;Object.assign(q,{x:-12+(me?0:dx*3.4-dz*0.6),z:-0.5+(me?0:dz*3.4+dx*0.6),y:0,vx:0,vz:0,yaw});}
  g.input(0,yaw,-0.72);});
await p.evaluate(()=>{window.__pin=true});
await place(); const pin=await p.evaluateHandle(()=>0);
const timer=setInterval(()=>place().catch(()=>{}),150); await frames(10); await p.screenshot({path:"tests/out/fx_shadow.png",timeout:120000}); clearInterval(timer);
await b.close();

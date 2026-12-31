// screenshots of every map, the gun models, reflections and body shadows from the real build
import { chromium } from 'playwright';
const base=process.argv[2]??'http://localhost:4173';
const b=await chromium.launch({executablePath:process.env.CHROME,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const p=await b.newPage({viewport:{width:960,height:540}}); const errors=[];
p.on('console',m=>{if(m.type()==='error'||/INVALID/.test(m.text()))errors.push(m.text().slice(0,600))}); p.on('pageerror',e=>errors.push(e.message));
await p.addInitScript(()=>localStorage.setItem('quality','high'));
await p.goto(base); await p.waitForFunction(()=>window.__game,null,{timeout:240000});
const frames=async(n=3)=>{const f=await p.evaluate(()=>window.__game.debug.frames);await p.waitForFunction(([f,n])=>window.__game.debug.frames>f+n,[f,n],{timeout:300000,polling:300});};
const what=process.argv[3]??'maps';
if(what==='maps'){
  for(const id of ['depot','harbor','town','desert','bunker','snow']){
    await p.evaluate(async id=>{await window.__game.shoot(id);const m=window.__game.renderer.map;document.getElementById('menu').hidden=true;
      window.__game.debug.pose={p:[-m.X+2.5,m.indoor?2.4:3.4,m.Z-4],yaw:-0.95,pitch:-0.13};},id);
    await frames(); await p.screenshot({path:`tests/out/map_${id}.png`,timeout:120000}); console.log(id);
  }
}else{
  for(const id of ['k2','ak47','ak12','rpg','awm','m870','deagle','katana','c4','p90','mp5','revolver']){
    await p.evaluate(id=>{document.getElementById('menu').hidden=true;window.__game.debug.pose={p:[-10,1.6,6],yaw:-1.2,pitch:-0.1};window.__game.view(id);},id);
    await frames(2); await p.screenshot({path:`tests/out/gun_${id}.png`,timeout:120000,clip:{x:300,y:180,width:660,height:360}});
  }
}
console.log('errors:',[...new Set(errors)].slice(0,6));
await b.close();

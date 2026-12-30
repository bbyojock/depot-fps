import { chromium } from 'playwright';
const base=process.argv[2]??'http://localhost:8787', quality=process.argv[3]??'high';
const b=await chromium.launch({executablePath:process.env.CHROME,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--autoplay-policy=no-user-gesture-required']});
const p=await b.newPage({viewport:{width:960,height:540}});
const errors=[]; p.on('console',m=>{if(m.type()==='error'||m.type()==='warning')errors.push(m.text().slice(0,900))}); p.on('pageerror',e=>errors.push(e.message));
await p.addInitScript(q=>localStorage.setItem('quality',q),quality);
await p.goto(base);
await p.waitForFunction(()=>window.__game,null,{timeout:180000}).catch(()=>console.log('load timeout'));
const poses={west:[[-17,1.65,-4],-1.9,0],mid:[[-9,1.65,2.5],-1.35,-0.08],puddle:[[-11,1.4,3],-1.0,-0.3],close:[[-13.5,1.5,0.4],Math.PI+0.5,-0.15],up:[[-3,1.65,8],0.5,0.5],east:[[16,3,-10],2.2,-0.22]};
for(const [name,[pos,yaw,pitch]] of Object.entries(poses)){
  if(process.argv[4]&&!process.argv[4].split(',').includes(name)) continue;
  await p.evaluate(([pos,yaw,pitch])=>{window.__game.debug.pose={p:pos,yaw,pitch};document.getElementById('menu').hidden=true;},[pos,yaw,pitch]);
  const n=await p.evaluate(()=>window.__game.debug.frames);
  await p.waitForFunction(n=>window.__game.debug.frames>n+4,n,{timeout:300000,polling:500});
  await p.screenshot({path:`tests/out/${name}.png`,timeout:120000}); console.log(name);
}
console.log([...new Set(errors)].slice(0,8).join('\n'));
await b.close();

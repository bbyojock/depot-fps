import { Match, move, DT, B_FWD, B_FIRE, B_ADS } from '../shared/sim.ts';
import type { Body } from '../shared/sim.ts';
import { Bot, newBoard, findPath, botLoadout, STYLES } from '../shared/bots.ts';
import type { Difficulty } from '../shared/bots.ts';
import { getMap, MAP_IDS } from '../shared/map.ts';
import { cleanLoadout } from '../shared/weapons.ts';
import assert from 'node:assert';
for(const id of MAP_IDS){
  const m=getMap(id);
  for(const a of m.spawns[0]) for(const b of m.spawns[1]){
    const path=findPath(m,a.x,a.z,b.x,b.z); assert(path.length>20,id+' spawns connected');
    const end=path.at(-1)!; assert(Math.hypot(end[0]-b.x,end[1]-b.z)<1.5,id+' path reaches enemy spawn');
  }
  const b:Body={x:m.spawns[0][0].x,y:0,z:-3.5,vx:0,vy:0,vz:0,ground:true};
  for(let i=0;i<900;i++) move(b,{seq:i,b:B_FWD,s:0,yaw:Math.PI/2,pitch:0},m);
  assert(b.x>-m.X,id+' wall stops player');
}
const ready=(g:Match,map='depot')=>{g.tick(DT);g.useMap(map);g.startRound();for(let i=0;i<300;i++)g.tick(DT);g.events.length=0;};
{ // fire rate and semi-auto are enforced by the authority
  const m=new Match(1,1); const a=m.add('a')!; m.add('b'); ready(m);
  for(let i=0;i<60;i++) m.apply(a,{seq:i,b:B_FIRE,s:0,yaw:0,pitch:0});
  assert(a.shots<=12,'fire rate limited '+a.shots);
  const before=a.shots; for(let i=0;i<30;i++) m.apply(a,{seq:80+i,b:0,s:1,yaw:0,pitch:0}); for(let i=0;i<120;i++) m.apply(a,{seq:100+i,b:B_FIRE,s:1,yaw:0,pitch:0}); assert.equal(a.shots-before,1,'pistol needs a new click');
}
for(const [weapon,slot] of [['frag',3],['rpg',0],['c4',4]] as const){ // explosives damage
  const m=new Match(1,3); const lo=['k2','k5','knife','frag','']; lo[slot]=weapon; const a=m.add('a',false,0,lo)!, b=m.add('b',false,1)!; ready(m,'desert');
  Object.assign(a,{x:-10,z:17}); Object.assign(b,{x:-3,z:17});
  const yaw=-Math.PI/2; const pitch=weapon==='rpg'?-0.04:weapon==='c4'?0:-0.1;
  if(weapon==='c4') Object.assign(b,{x:-8});
  for(let i=0;i<30;i++){m.apply(a,{seq:i,b:0,s:slot,yaw,pitch});m.tick(DT);}
  m.apply(a,{seq:40,b:B_FIRE,s:slot,yaw,pitch});
  for(let i=0;i<90;i++){m.apply(a,{seq:50+i,b:0,s:slot,yaw,pitch});m.tick(DT);}
  if(weapon==='c4'){ assert.equal(b.hp,100,'c4 waits for detonator'); m.apply(a,{seq:200,b:B_ADS,s:slot,yaw,pitch}); }
  for(let i=0;i<200;i++) m.tick(DT);
  assert(a.damage>0,weapon+' damages');
}
{ // voting shifts probability
  let town=0; for(let s=0;s<600;s++){const m=new Match(1,s*7+1);m.add('a');m.add('b');m.tick(DT);m.vote(0,'town');m.vote(1,'town');for(let i=0;i<1200&&m.phase==='vote';i++)m.tick(DT);if(m.map.id==='town')town++;}
  assert(town>260&&town<420,'two votes => 7/12: '+town);
}
assert.deepEqual(cleanLoadout(['awm','deagle','katana','frag','c4'],['deagle']),['k2','deagle','knife','frag',''],'unowned weapons rejected');
for(const size of [1,2]) for(const id of MAP_IDS){
  const g=new Match(size,id.length*31+size), board=newBoard(), bots:Bot[]=[];
  for(let i=0;i<size*2;i++){const d:Difficulty=i%2===0?'hard':'easy';const p=g.add('bot'+i,true,i%2,botLoadout(d))!; bots.push(new Bot(p.id,d,STYLES[i%3],board));}
  g.tick(DT); g.useMap(id); g.startRound();
  let steps=0,kills=0;
  while(g.phase!=='over'&&steps<60*2000){ g.tick(DT); for(const bt of bots) g.apply(g.players.find(p=>p.id===bt.id)!,bt.think(g)); kills+=g.events.filter(e=>e.t==='kill').length; g.events.length=0; steps++; }
  assert(g.phase==='over',`${id} ${size}v${size} finished ${g.score} ${g.round}`);
  console.log(id,`${size}v${size}`,g.score.join(':'),'rounds',g.round,'seconds',Math.round(steps/60),'kills',kills);
}
console.log('sim tests OK');

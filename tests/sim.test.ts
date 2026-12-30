import type { Body } from '../shared/sim.ts';
import { Match, move, DT, B_FWD, B_FIRE } from '../shared/sim.ts';
import { Bot, newBoard, findPath, STYLES } from '../shared/bots.ts';
import type { Difficulty } from '../shared/bots.ts';
import assert from 'node:assert';
// collision: run into the west wall forever
const b:Body={x:-18,y:0,z:-3.5,vx:0,vy:0,vz:0,ground:true};
for(let i=0;i<600;i++) move(b,{seq:i,b:B_FWD,yaw:Math.PI/2,pitch:0});
assert(b.x>-19.7,'wall stops player');
assert(findPath(-18,-3.5,18,3.5).length>20,'spawn to spawn path');
// cheating: fire rate cannot exceed 10/s whatever the client sends
const m=new Match(1,1); const a=m.add('a')!; m.add('b'); m.tick(DT); for(let i=0;i<200;i++) m.tick(DT);
for(let i=0;i<60;i++) m.apply(a,{seq:i,b:B_FIRE,yaw:0,pitch:0});
assert(a.shots<=11,'fire rate limited '+a.shots);
// bot matches finish and difficulty matters
for(const size of [1,2]){
  const wins=[0,0];
  for(let trial=0;trial<3;trial++){
    const g=new Match(size,trial+5), board=newBoard(), bots:Bot[]=[];
    for(let i=0;i<size*2;i++){const p=g.add('bot'+i,true,i%2)!; const d:Difficulty=p.team===0?'hard':'easy'; bots.push(new Bot(p.id,d,STYLES[i%3],board));}
    let steps=0;
    while(g.phase!=='over'&&steps<60*1500){ g.tick(DT); for(const bt of bots) g.apply(g.players.find(p=>p.id===bt.id)!,bt.think(g)); g.events.length=0; steps++; }
    assert(g.phase==='over',`match ${size}v${size} finished`); wins[g.score[0]>g.score[1]?0:1]++;
    console.log(`${size}v${size} score`,g.score,'rounds',g.round,'game seconds',Math.round(steps/60));
  }
  console.log('hard vs easy wins',wins);
}
console.log('sim tests OK');

// protocol-level checks against a running Worker (no browser): accounts, shop, matchmaking, vote, reward
import assert from 'node:assert';
import {getMap} from '../shared/map.ts';
import {visible} from '../shared/sim.ts';
import {findPath} from '../shared/bots.ts';
const base='http://localhost:8787';
const post=async(p,b)=>{const r=await fetch(base+p,{method:'POST',body:JSON.stringify(b)});return {status:r.status,...await r.json()};};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(f,ms=30000)=>{const end=Date.now()+ms;while(!f()){assert(Date.now()<end,'timed out: '+f);await sleep(100);}};

// shop
let a=await post('/api/account',{name:'one'}); assert.equal(a.credits,1000); assert.deepEqual(a.loadout,['k2','k5','knife','frag','']);
assert.equal((await post('/api/buy',{name:'one',token:a.token,id:'ak47'})).status,400,'not enough credits');
assert.equal((await post('/api/buy',{name:'one',token:a.token,id:'__proto__'})).status,400);
let r=await post('/api/equip',{name:'one',token:a.token,loadout:['awm','k5','knife','frag','c4']});
assert.deepEqual(r.loadout,['k2','k5','knife','frag',''],'unowned weapons cannot be equipped');
r=await post('/api/buy',{name:'one',token:a.token,id:'glock'}); assert.equal(r.credits,300); assert.equal(r.loadout[1],'glock');
r=await post('/api/buy',{name:'one',token:r.token,id:'glock'}); assert.equal(r.credits,300,'no double charge');
const forged=await post('/api/account',{name:'x',token:r.token.split('.')[0]+'.AAAA'}); assert.equal(forged.credits,1000,'bad signature gets a new account');
a=r; const b=await post('/api/account',{name:'two'});

function join(code,t){return new Promise((res,rej)=>{const ws=new WebSocket(base.replace('http','ws')+`/api/room/${code}?token=${t}`);const c={ws,snap:null,reward:null,send:o=>ws.send(JSON.stringify(o))};
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.t==='welcome'){c.id=m.id;res(c)}if(m.t==='snap')c.snap=m;if(m.t==='reward')c.reward=m;if(m.t==='error')rej(new Error(m.message))};ws.onerror=()=>rej(new Error('refused'));});}

const q1=await post('/api/quick',{size:1}), q2=await post('/api/quick',{size:1}); assert.equal(q1.code,q2.code,'quick match pairs players');
await assert.rejects(join(q1.code,'forged.token'),'forged token rejected');
await assert.rejects(join('ZZZZZ',a.token),'unknown room rejected');
const c1=await join(q1.code,a.token), c2=await join(q1.code,b.token);
await until(()=>c1.snap?.phase==='vote'); assert.equal(c1.snap.p.find(p=>p.i===c1.id).lo[1],'glock','server loadout used');
c1.send({t:'vote',map:'snow'}); c2.send({t:'vote',map:'snow'});
await until(()=>c1.snap.phase==='load'||Object.keys(c1.snap.votes).length===2,5000);
await until(()=>c1.snap.phase==='load'); const map=c1.snap.map; console.log('map',map);
c1.send({t:'ready',map}); c2.send({t:'ready',map});
await until(()=>c1.snap.phase==='freeze'||c1.snap.phase==='live',5000);
// c1 walks over to the idle opponent and shoots until the match ends
const gm=getMap(map); let seq=0;
const drive=setInterval(()=>{ const s=c1.snap, me=s.p.find(p=>p.i===c1.id), foe=s.p.find(p=>p.i===c2.id); if(s.phase!=='live'||!me.al||!foe.al) return;
  const see=visible(gm,[me.x,me.y+1.6,me.z],[foe.x,foe.y+1.2,foe.z])&&Math.hypot(foe.x-me.x,foe.z-me.z)<25;
  const path=see?null:findPath(gm,me.x,me.z,foe.x,foe.z); const next=see?foe:(path?.find(q=>Math.hypot((q.x??q[0])-me.x,(q.z??q[1])-me.z)>0.8)??foe);
  const dx=(next.x??next[0])-me.x, dz=(next.z??next[1])-me.z, yaw=Math.atan2(-dx,-dz), pitch=see?Math.atan2(1.2-1.6,Math.hypot(dx,dz)):0;
  const c=[]; for(let i=0;i<3;i++){seq++; c.push({seq,b:see?(seq%12<8?32:0)|(me.mg[0]===0?64:0):1,yaw,pitch,s:0,view:s.time});} c1.send({t:'cmds',c}); },100);
await until(()=>c1.snap.phase==='over',200000); clearInterval(drive);
const me=c1.snap.p.find(p=>p.i===c1.id); assert.equal(c1.snap.score[me.tm],5);
await until(()=>c1.reward,5000); assert.equal(c1.reward.total,900); assert.equal(c2.reward,null,'loser gets nothing');
assert.equal((await post('/api/account',{name:'one',token:a.token})).credits,900,'reward persisted');
r=await post('/api/buy',{name:'one',token:a.token,id:'deagle'}); assert.equal(r.status,400);
c1.send({t:'leave'});
console.log('server OK: shop, quick match, vote, server loadout, win reward'); c2.ws.close(); process.exit(0);

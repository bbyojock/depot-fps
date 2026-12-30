// protocol-level checks against a running Worker (no browser)
import assert from 'node:assert';
const base='http://localhost:8787';
const post=async(p,b)=>(await fetch(base+p,{method:'POST',body:JSON.stringify(b)})).json();
const token=async n=>(await post('/api/session',{name:n})).token;
function join(code,t){return new Promise((res,rej)=>{const ws=new WebSocket(base.replace('http','ws')+`/api/room/${code}?token=${t}`);const c={ws,snap:null};
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.t==='welcome'){c.id=m.id;res(c)}if(m.t==='snap')c.snap=m;if(m.t==='error')rej(new Error(m.message))};ws.onerror=()=>rej(new Error('refused'));});}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const a=await post('/api/quick',{size:2}), b=await post('/api/quick',{size:2});
assert.equal(a.code,b.code,'quick match pairs players');
const c1=await join(a.code,await token('one')), c2=await join(b.code,await token('two'));
await sleep(500); assert.equal(c1.snap.p.length,2); assert.equal(c1.snap.phase,'waiting');
assert.notEqual(c1.snap.p[0].tm,c1.snap.p[1].tm);
c1.ws.send(JSON.stringify({t:'fill'})); await sleep(5000);
assert.equal(c1.snap.p.length,4,'2v2 filled'); assert.equal(c1.snap.phase,'live');
const bot=c1.snap.p.find(p=>p.b); const at=[bot.x,bot.z]; await sleep(1500);
const now=c1.snap.p.find(p=>p.i===bot.i); assert(Math.hypot(now.x-at[0],now.z-at[1])>1,'server bots move');
await assert.rejects(join(a.code,'forged.token'),'forged token rejected');
await assert.rejects(join('ZZZZZ',await token('x')),'unknown room rejected');
c1.ws.send(JSON.stringify({t:'leave'})); await sleep(800);
assert.equal(c2.snap.p.length,4,'leaver replaced by a bot'); assert.equal(c2.snap.p.filter(p=>p.b).length,3);
console.log('server OK: quick match, 2v2 bot fill, auth, leave handling'); c2.ws.close(); process.exit(0);

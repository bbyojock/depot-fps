import { getMap, MAP_IDS } from './map.ts';
import type { V3, GameMap, Box } from './map.ts';
import { WEAPONS, DEFAULT_LOADOUT } from './weapons.ts';
import type { Weapon } from './weapons.ts';
export const DT = 1/60, RADIUS = 0.34, HEIGHT = 1.8, EYE = 1.64;
export const ROUNDS_TO_WIN = 5, ROUND_TIME = 120, VOTE_TIME = 15, SWAP_TIME = 0.4;
export const B_FWD=1,B_BACK=2,B_LEFT=4,B_RIGHT=8,B_JUMP=16,B_FIRE=32,B_RELOAD=64,B_WALK=128,B_ADS=256;
export interface Cmd { seq:number; b:number; yaw:number; pitch:number; s:number; view?:number; }
export interface Body { x:number;y:number;z:number;vx:number;vy:number;vz:number; ground:boolean; }
export interface Player extends Body {
  id:number; team:number; name:string; bot:boolean; yaw:number; pitch:number; hp:number; alive:boolean;
  lo:string[]; mag:number[]; res:number[]; slot:number; swap:number; trigger:boolean; blind:number;
  cool:number; reload:number; heat:number; kills:number; deaths:number; damage:number; shots:number; hits:number; ack:number; connected:boolean;
}
export interface Projectile { id:number; kind:'rocket'|'frag'|'smoke'|'flash'|'c4'; owner:number; p:V3; v:V3; fuse:number; stuck:boolean; }
export interface Smoke { p:V3; t:number; }
export type Ev =
  | {t:'shot'; id:number; w:string; o:V3; e:V3[]; n:V3[]; hit:number}
  | {t:'swing'|'throw'; id:number; w:string}
  | {t:'hurt'; id:number; by:number; hp:number; head:boolean}
  | {t:'kill'; id:number; by:number; head:boolean; w:string}
  | {t:'boom'|'flash'|'smoke'; p:V3}
  | {t:'round'; winner:number; score:[number,number]}
  | {t:'start'; round:number}
  | {t:'match'; winner:number};

function overlaps(solids:Box[],x:number,y:number,z:number,h=HEIGHT){
  for(const s of solids) if(x+RADIUS>s.min[0]&&x-RADIUS<s.max[0]&&y+h>s.min[1]&&y<s.max[1]&&z+RADIUS>s.min[2]&&z-RADIUS<s.max[2]) return s;
  return null;
}
/** Deterministic movement: identical on client (prediction) and server (authority). */
export function move(p:Body, c:Cmd, map:GameMap, weight=1){
  const solids=map.solids, speed = ((c.b&(B_WALK|B_ADS)) ? 2.4 : 5.0)*weight;
  let f=(c.b&B_FWD?1:0)-(c.b&B_BACK?1:0), s=(c.b&B_RIGHT?1:0)-(c.b&B_LEFT?1:0);
  const l=Math.hypot(f,s)||1; f/=l; s/=l;
  const sn=Math.sin(c.yaw), cs=Math.cos(c.yaw);
  const wx=(-sn*f+cs*s)*speed, wz=(-cs*f-sn*s)*speed;
  const k=Math.min(1,(p.ground?14:2.2)*DT);
  p.vx+=(wx-p.vx)*k; p.vz+=(wz-p.vz)*k;
  if((c.b&B_JUMP)&&p.ground){p.vy=5.6;p.ground=false;}
  p.vy-=16*DT;
  for(const axis of ['x','z'] as const){
    const d=(axis==='x'?p.vx:p.vz)*DT; if(!d) continue;
    const old=p[axis]; p[axis]+=d;
    const hit=overlaps(solids,p.x,p.y,p.z);
    if(hit){
      const rise=hit.max[1]-p.y;
      if(p.ground&&rise>0&&rise<=0.45&&!overlaps(solids,p.x,hit.max[1]+0.001,p.z)) p.y=hit.max[1]+0.001;
      else { p[axis]=old; if(axis==='x')p.vx=0; else p.vz=0; }
    }
  }
  p.ground=false;
  const oy=p.y; p.y+=p.vy*DT;
  const hit=overlaps(solids,p.x,p.y,p.z);
  if(hit){ if(p.vy<=0){p.y=hit.max[1];p.ground=true;} else p.y=oy; p.vy=0; }
  if(p.y<=0){p.y=0;p.vy=0;p.ground=true;}
}
export const dirFrom=(yaw:number,pitch:number):V3=>[-Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),-Math.cos(yaw)*Math.cos(pitch)];
export function rayBox(o:V3,d:V3,min:V3,max:V3):{t:number;n:V3}|null{
  let t0=0,t1=1e9,axis=0,sign=0;
  for(let i=0;i<3;i++){
    const inv=1/(d[i]||1e-9); let a=(min[i]-o[i])*inv,b=(max[i]-o[i])*inv,s=-1;
    if(a>b){const t=a;a=b;b=t;s=1;}
    if(a>t0){t0=a;axis=i;sign=s;} if(b<t1)t1=b; if(t0>t1) return null;
  }
  const n:V3=[0,0,0]; n[axis]=sign; return {t:t0,n};
}
export function raycastWorld(map:GameMap,o:V3,d:V3,max=200){
  let t=max,n:V3=[0,0,0];
  for(const s of map.solids){const h=rayBox(o,d,s.min,s.max); if(h&&h.t<t){t=h.t;n=h.n;}}
  return {t,n};
}
export function visible(map:GameMap,a:V3,b:V3){
  const d:V3=[b[0]-a[0],b[1]-a[1],b[2]-a[2]]; const l=Math.hypot(...d)||1;
  return raycastWorld(map,a,[d[0]/l,d[1]/l,d[2]/l],l).t>=l-0.01;
}
export function smoked(smokes:Smoke[],a:V3,b:V3){
  const d:V3=[b[0]-a[0],b[1]-a[1],b[2]-a[2]], l2=d[0]*d[0]+d[1]*d[1]+d[2]*d[2]||1;
  return smokes.some(s=>{const k=Math.max(0,Math.min(1,((s.p[0]-a[0])*d[0]+(s.p[1]-a[1])*d[1]+(s.p[2]-a[2])*d[2])/l2));
    return Math.hypot(a[0]+d[0]*k-s.p[0],a[1]+d[1]*k-s.p[1],a[2]+d[2]*k-s.p[2])<2.6;});
}
export function hitPlayer(o:V3,d:V3,p:{x:number;y:number;z:number}){
  const body=rayBox(o,d,[p.x-0.3,p.y,p.z-0.3],[p.x+0.3,p.y+1.48,p.z+0.3]);
  const head=rayBox(o,d,[p.x-0.15,p.y+1.48,p.z-0.15],[p.x+0.15,p.y+1.82,p.z+0.15]);
  if(head&&(!body||head.t<=body.t)) return {t:head.t,head:true};
  return body?{t:body.t,head:false}:null;
}
export const weaponOf=(p:{lo:string[];slot:number}):Weapon=>WEAPONS[p.lo[p.slot]]??WEAPONS.knife;

type Pos={x:number;y:number;z:number};
/** Authoritative match. Runs inside the Durable Object online, and in the browser offline. */
export class Match {
  players:Player[]=[]; score:[number,number]=[0,0]; round=0; time=0;
  phase:'waiting'|'vote'|'load'|'freeze'|'live'|'end'|'over'='waiting'; timer=0; events:Ev[]=[];
  map:GameMap=getMap('depot'); votes=new Map<number,string>(); ready=new Set<number>(); projectiles:Projectile[]=[]; smokes:Smoke[]=[];
  private history:{time:number;pos:Map<number,Pos>}[]=[]; private nextId=1;
  size:number; private rng:()=>number;
  constructor(size:number, seed=Date.now()){
    this.size=size; let a=seed>>>0;
    this.rng=()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return((t^t>>>14)>>>0)/4294967296};
  }
  add(name:string,bot=false,team?:number,loadout:string[]=DEFAULT_LOADOUT):Player|null{
    const count=(t:number)=>this.players.filter(p=>p.team===t).length;
    const tm=team??(count(0)<=count(1)?0:1);
    if(count(tm)>=this.size) return null;
    let id=0; while(this.players.some(p=>p.id===id)) id++;
    const p:Player={id,team:tm,name,bot,x:0,y:0,z:0,vx:0,vy:0,vz:0,ground:true,yaw:0,pitch:0,hp:100,alive:false,lo:[...loadout],mag:[0,0,0,0,0],res:[0,0,0,0,0],slot:0,swap:0,trigger:false,blind:0,
      cool:0,reload:0,heat:0,kills:0,deaths:0,damage:0,shots:0,hits:0,ack:0,connected:true};
    this.players.push(p); this.spawn(p); return p;
  }
  get full(){return this.players.length===this.size*2;}
  private spawn(p:Player){
    const slot=this.players.filter(q=>q.team===p.team).indexOf(p);
    const s=this.map.spawns[p.team][Math.max(0,slot)%2];
    Object.assign(p,{x:s.x,y:0,z:s.z,vx:0,vy:0,vz:0,yaw:s.yaw,pitch:0,hp:100,alive:true,slot:0,swap:0,reload:0,cool:0,heat:0,blind:0,ground:true});
    p.mag=p.lo.map(id=>WEAPONS[id]?.mag??0); p.res=p.lo.map(id=>WEAPONS[id]?.reserve??0);
  }
  startVote(){ this.phase='vote'; this.timer=VOTE_TIME; this.votes.clear(); this.ready.clear(); this.projectiles=[]; this.smokes=[]; }
  vote(id:number,map:string){ if(this.phase==='vote'&&(MAP_IDS as readonly string[]).includes(map)) this.votes.set(id,map); }
  /** every map keeps a base weight of 1, each vote adds 3 */
  weights(){ return MAP_IDS.map(m=>1+3*[...this.votes.values()].filter(v=>v===m).length); }
  private pickMap(){
    const w=this.weights(); let r=this.rng()*w.reduce((a,b)=>a+b,0), i=0; while(i<w.length-1&&r>=w[i]){r-=w[i];i++;}
    this.useMap(MAP_IDS[i]); this.phase='load'; this.timer=25; this.ready.clear();
  }
  useMap(id:string){ this.map=getMap(id); this.players.forEach(p=>this.spawn(p)); }
  startRound(){ this.round++; this.projectiles=[]; this.smokes=[]; this.players.forEach(p=>this.spawn(p)); this.phase='freeze'; this.timer=4; this.history=[]; this.events.push({t:'start',round:this.round}); }
  restart(){ this.score=[0,0]; this.round=0; this.players.forEach(p=>{p.kills=p.deaths=p.damage=p.shots=p.hits=0}); this.startVote(); }
  /** apply one input command for one player (exactly DT of game time for that player) */
  apply(p:Player,c:Cmd){
    p.ack=c.seq;
    if(!Number.isFinite(c.yaw)||!Number.isFinite(c.pitch)) return;
    p.yaw=c.yaw; p.pitch=Math.max(-1.54,Math.min(1.54,c.pitch));
    if(c.s!==p.slot&&c.s>=0&&c.s<5&&Number.isInteger(c.s)&&p.lo[c.s]){p.slot=c.s;p.swap=SWAP_TIME;p.reload=0;}
    const w=weaponOf(p);
    p.cool=Math.max(0,p.cool-DT); p.swap=Math.max(0,p.swap-DT); p.heat=Math.max(0,p.heat-DT*2.6);
    if(p.reload>0){p.reload-=DT; if(p.reload<=0){p.reload=0;const n=Math.min(w.mag-p.mag[p.slot],p.res[p.slot]);p.mag[p.slot]+=n;p.res[p.slot]-=n;}}
    const held=!!(c.b&B_FIRE), pressed=held&&!p.trigger; p.trigger=held;
    if(!p.alive||this.phase==='freeze') return;
    move(p,c,this.map,w.speed);
    const canReload=w.mag>0&&p.mag[p.slot]<w.mag&&p.res[p.slot]>0&&!p.reload;
    if((c.b&B_RELOAD)&&canReload&&(w.kind==='gun'||w.kind==='shotgun'||w.kind==='rocket')) p.reload=w.reload;
    if(this.phase!=='live'||p.swap>0) return;
    if(w.kind==='c4'&&(c.b&B_ADS)){ for(const q of this.projectiles) if(q.kind==='c4'&&q.owner===p.id) q.fuse=0; }
    if(!(w.auto?held:pressed)||p.cool>1e-6||p.reload) return;
    if(w.kind==='melee'){ this.melee(p,w,c); return; }
    if(p.mag[p.slot]<=0){
      if(p.res[p.slot]>0){ if(w.kind==='gun'||w.kind==='shotgun'||w.kind==='rocket') p.reload=w.reload; else {p.mag[p.slot]=1;p.res[p.slot]--;} }
      return;
    }
    p.mag[p.slot]--; p.cool=w.rate;
    if(w.kind==='gun'||w.kind==='shotgun') this.fire(p,w,c);
    else this.launch(p,w);
    if(p.mag[p.slot]===0&&p.res[p.slot]>0&&(w.kind==='rocket'||w.kind==='c4'||w.slot===3)){ if(w.kind==='rocket') p.reload=w.reload; else {p.mag[p.slot]=1;p.res[p.slot]--;p.cool=1;} }
  }
  private hurt(target:Player,by:Player,dmg:number,head:boolean,weapon:string){
    if(!target.alive||this.phase!=='live') return;
    dmg=Math.round(dmg); if(dmg<=0) return;
    if(target.team!==by.team){ by.hits++; by.damage+=Math.min(dmg,target.hp); }
    target.hp=Math.max(0,target.hp-dmg);
    this.events.push({t:'hurt',id:target.id,by:by.id,hp:target.hp,head});
    if(!target.hp){target.alive=false;target.deaths++;if(target.team!==by.team)by.kills++;this.events.push({t:'kill',id:target.id,by:by.id,head,w:weapon});}
  }
  private melee(p:Player,w:Weapon,c:Cmd){
    p.cool=w.rate; this.events.push({t:'swing',id:p.id,w:w.id});
    const o:V3=[p.x,p.y+EYE,p.z], d=dirFrom(p.yaw,p.pitch), wall=raycastWorld(this.map,o,d,2.3).t;
    for(const q of this.players){
      if(q.team===p.team||!q.alive) continue;
      const dx=q.x-p.x,dz=q.z-p.z,dist=Math.hypot(dx,dz);
      const facing=(d[0]*dx+d[2]*dz)/((Math.hypot(d[0],d[2])*dist)||1);
      if(dist>2.1||facing<0.7||Math.abs(q.y-p.y)>1.2||wall<dist-0.4) continue;
      const back=Math.cos(p.yaw-q.yaw)>0.5;
      this.hurt(q,p,w.dmg*(back?2.4:1),back,w.id); break;
    }
  }
  private fire(p:Player,w:Weapon,c:Cmd){
    p.shots++;
    const speed=Math.hypot(p.vx,p.vz), ads=!!(c.b&B_ADS);
    const base=(ads?w.ads:w.spread)+speed*(w.scope?0.012:0.004)+(p.ground?0:0.05)+p.heat*0.022*w.kick;
    p.heat=Math.min(1.2,p.heat+0.17);
    const o:V3=[p.x,p.y+EYE,p.z];
    // lag compensation: rewind targets to what the shooter saw, at most 250 ms
    const view=Math.max(this.time-0.25,Math.min(this.time,c.view??this.time));
    const pellets=w.kind==='shotgun'?9:1, ends:V3[]=[], normals:V3[]=[]; let struck=-1;
    const dmg=new Map<Player,{d:number;head:boolean}>();
    for(let i=0;i<pellets;i++){
      const a=this.rng()*Math.PI*2, r=Math.sqrt(this.rng())*base;
      const d=dirFrom(p.yaw+Math.cos(a)*r, p.pitch+Math.sin(a)*r);
      const wall=raycastWorld(this.map,o,d);
      let best=wall.t,target:Player|null=null,head=false;
      for(const q of this.players){
        if(q.team===p.team||!q.alive) continue;
        const h=hitPlayer(o,d,this.past(q,view));
        if(h&&h.t<best){best=h.t;target=q;head=h.head;}
      }
      ends.push([o[0]+d[0]*best,o[1]+d[1]*best,o[2]+d[2]*best]); normals.push(target?[0,0,0]:wall.n);
      if(target){
        const falloff=Math.max(w.kind==='shotgun'?0.25:0.65,1-Math.max(0,best-w.range)/(w.kind==='shotgun'?14:60));
        const got=dmg.get(target)??{d:0,head:false}; got.d+=w.dmg*(head?w.head:1)*falloff; got.head||=head; dmg.set(target,got); struck=target.id;
      }
    }
    this.events.push({t:'shot',id:p.id,w:w.id,o,e:ends,n:normals,hit:struck});
    for(const [t,g] of dmg) this.hurt(t,p,g.d,g.head,w.id);
  }
  private launch(p:Player,w:Weapon){
    p.shots++;
    const d=dirFrom(p.yaw,p.pitch), o:V3=[p.x+d[0]*0.4,p.y+EYE-0.12,p.z+d[2]*0.4];
    if(raycastWorld(this.map,[p.x,p.y+EYE,p.z],d,0.6).t<0.6){o[0]=p.x;o[2]=p.z;}
    const speed=w.kind==='rocket'?34:w.kind==='c4'?6:15;
    const v:V3=[d[0]*speed,d[1]*speed+(w.kind==='rocket'?0:2.2),d[2]*speed];
    if(w.kind==='c4') this.projectiles=this.projectiles.filter(q=>!(q.kind==='c4'&&q.owner===p.id&&this.projectiles.filter(r=>r.kind==='c4'&&r.owner===p.id).length>1));
    const fuse=w.kind==='rocket'?5:w.kind==='frag'?2.6:w.kind==='c4'?1e9:1.8;
    this.projectiles.push({id:this.nextId++,kind:w.kind as Projectile['kind'],owner:p.id,p:o,v,fuse,stuck:false});
    this.events.push({t:'throw',id:p.id,w:w.id});
  }
  private stepProjectiles(dt:number){
    for(const q of [...this.projectiles]){
      q.fuse-=dt; let boom=q.fuse<=0;
      if(!q.stuck&&!boom){
        if(q.kind!=='rocket') q.v[1]-=14*dt;
        const len=Math.hypot(...q.v)*dt||1e-6, d:V3=[q.v[0]*dt/len,q.v[1]*dt/len,q.v[2]*dt/len];
        const hit=raycastWorld(this.map,q.p,d,len+0.08);
        let near=hit.t;
        if(q.kind==='rocket'){ const owner=this.players.find(p=>p.id===q.owner);
          for(const t of this.players){ if(!t.alive||t.team===owner?.team) continue; const h=hitPlayer(q.p,d,t); if(h&&h.t<Math.min(len,near)){near=h.t;hit.n=[-d[0],-d[1],-d[2]];} } }
        if(near<len+0.08){
          const at=Math.max(0,near-0.08); q.p=[q.p[0]+d[0]*at,q.p[1]+d[1]*at,q.p[2]+d[2]*at];
          if(q.kind==='rocket') boom=true;
          else if(q.kind==='c4'){q.stuck=true;}
          else { const n=hit.n, dot=q.v[0]*n[0]+q.v[1]*n[1]+q.v[2]*n[2]; q.v=[(q.v[0]-2*dot*n[0])*0.5,(q.v[1]-2*dot*n[1])*0.45,(q.v[2]-2*dot*n[2])*0.5]; }
        } else q.p=[q.p[0]+q.v[0]*dt,q.p[1]+q.v[1]*dt,q.p[2]+q.v[2]*dt];
        if(q.p[1]<0.06){ q.p[1]=0.06; if(q.kind==='rocket') boom=true; else if(q.kind==='c4') q.stuck=true; else { q.v=[q.v[0]*0.7,Math.abs(q.v[1])*0.35,q.v[2]*0.7]; } }
      }
      if(boom){ this.projectiles=this.projectiles.filter(x=>x!==q); this.detonate(q); }
    }
    for(const s of this.smokes) s.t-=dt; this.smokes=this.smokes.filter(s=>s.t>0);
  }
  private detonate(q:Projectile){
    const at:V3=[q.p[0],q.p[1]+0.25,q.p[2]], owner=this.players.find(p=>p.id===q.owner);
    if(q.kind==='smoke'){ this.smokes.push({p:[q.p[0],q.p[1]+1.2,q.p[2]],t:12}); this.events.push({t:'smoke',p:at}); return; }
    if(q.kind==='flash'){
      this.events.push({t:'flash',p:at});
      for(const t of this.players){ if(!t.alive) continue; const eye:V3=[t.x,t.y+EYE,t.z]; const dx=at[0]-eye[0],dy=at[1]-eye[1],dz=at[2]-eye[2],l=Math.hypot(dx,dy,dz)||1;
        if(l>22||!visible(this.map,eye,at)) continue; const f=dirFrom(t.yaw,t.pitch); const facing=(f[0]*dx+f[1]*dy+f[2]*dz)/l; t.blind=Math.max(t.blind,facing>0.3?3.2*(1-l/30):0.7*(1-l/30)); }
      return;
    }
    this.events.push({t:'boom',p:at});
    if(!owner) return;
    const R=q.kind==='c4'?7.5:q.kind==='rocket'?5.5:6, power=WEAPONS[q.kind==='rocket'?'rpg':q.kind].dmg;
    for(const t of this.players){
      if(!t.alive||(t.team===owner.team&&t!==owner)) continue;
      const c:V3=[t.x,t.y+1,t.z], l=Math.hypot(c[0]-at[0],c[1]-at[1],c[2]-at[2]);
      if(l>R||(!visible(this.map,at,c)&&!visible(this.map,at,[t.x,t.y+1.7,t.z]))) continue;
      this.hurt(t,owner,power*Math.min(1,1.25-l/R)*(t===owner?0.6:1),false,q.kind==='rocket'?'rpg':q.kind);
    }
  }
  private past(q:Player,t:number):Pos{
    const h=this.history;
    for(let i=h.length-1;i>0;i--){
      const a=h[i-1],b=h[i];
      if(a.time<=t&&t<=b.time){
        const pa=a.pos.get(q.id),pb=b.pos.get(q.id); if(!pa||!pb) break;
        const k=(t-a.time)/(b.time-a.time||1);
        return {x:pa.x+(pb.x-pa.x)*k,y:pa.y+(pb.y-pa.y)*k,z:pa.z+(pb.z-pa.z)*k};
      }
    }
    return q;
  }
  /** advance match clock and rules */
  tick(dt:number){
    this.time+=dt;
    this.history.push({time:this.time,pos:new Map(this.players.map(p=>[p.id,{x:p.x,y:p.y,z:p.z}]))});
    while(this.history.length&&this.history[0].time<this.time-1) this.history.shift();
    for(const p of this.players) p.blind=Math.max(0,p.blind-dt);
    if(this.phase==='waiting'){ if(this.full) this.startVote(); return; }
    this.timer-=dt;
    if(this.phase==='live'||this.phase==='end') this.stepProjectiles(dt);
    if(this.phase==='vote'){ if(this.timer<=0||this.players.every(p=>this.votes.has(p.id))&&this.timer<VOTE_TIME-3) this.pickMap(); }
    else if(this.phase==='load'){ if(this.timer<=0||this.players.every(p=>p.bot||!p.connected||this.ready.has(p.id))) this.startRound(); }
    else if(this.phase==='freeze'&&this.timer<=0){this.phase='live';this.timer=ROUND_TIME;}
    else if(this.phase==='live'){
      const alive=[0,1].map(t=>this.players.filter(p=>p.team===t&&p.alive));
      let w:number|null=null;
      if(!alive[0].length||!alive[1].length) w=alive[0].length?0:alive[1].length?1:-1;
      else if(this.timer<=0){
        const hp=alive.map(a=>a.reduce((s,p)=>s+p.hp,0));
        w=alive[0].length!==alive[1].length?(alive[0].length>alive[1].length?0:1):hp[0]===hp[1]?-1:hp[0]>hp[1]?0:1;
      }
      if(w!==null){
        if(w>=0) this.score[w]++;
        this.phase='end'; this.timer=4; this.events.push({t:'round',winner:w,score:[...this.score]});
      }
    } else if(this.phase==='end'&&this.timer<=0){
      const w=this.score.findIndex(s=>s>=ROUNDS_TO_WIN);
      if(w>=0){this.phase='over';this.timer=10;this.events.push({t:'match',winner:w});} else this.startRound();
    } else if(this.phase==='over'&&this.timer<=0) this.restart();
  }
}

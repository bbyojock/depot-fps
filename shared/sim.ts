import { solids, SPAWNS, BOUNDS } from './map.ts';
import type { V3 } from './map.ts';
export const DT = 1/60, RADIUS = 0.34, HEIGHT = 1.8, EYE = 1.64;
export const MAG = 30, FIRE_INTERVAL = 0.1, RELOAD = 1.9, DAMAGE = 24, HEAD_MULT = 2.6, ROUNDS_TO_WIN = 5, ROUND_TIME = 90;
export const B_FWD=1,B_BACK=2,B_LEFT=4,B_RIGHT=8,B_JUMP=16,B_FIRE=32,B_RELOAD=64,B_WALK=128,B_ADS=256;
export interface Cmd { seq:number; b:number; yaw:number; pitch:number; view?:number; }
export interface Body { x:number;y:number;z:number;vx:number;vy:number;vz:number; ground:boolean; }
export interface Player extends Body {
  id:number; team:number; name:string; bot:boolean; yaw:number; pitch:number; hp:number; alive:boolean;
  ammo:number; cool:number; reload:number; heat:number; kills:number; deaths:number; damage:number; shots:number; hits:number; ack:number; connected:boolean;
}
export type Ev =
  | {t:'shot'; id:number; o:V3; e:V3; n:V3; hit:number; head:boolean}
  | {t:'hurt'; id:number; by:number; hp:number; head:boolean}
  | {t:'kill'; id:number; by:number; head:boolean}
  | {t:'round'; winner:number; score:[number,number]}
  | {t:'start'; round:number}
  | {t:'match'; winner:number};

function overlaps(x:number,y:number,z:number,h=HEIGHT){
  for(const s of solids){
    if(x+RADIUS>s.min[0]&&x-RADIUS<s.max[0]&&y+h>s.min[1]&&y<s.max[1]&&z+RADIUS>s.min[2]&&z-RADIUS<s.max[2]) return s;
  }
  return null;
}
/** Deterministic movement: identical on client (prediction) and server (authority). */
export function move(p:Body, c:Cmd){
  const speed = (c.b&(B_WALK|B_ADS)) ? 2.4 : 5.0;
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
    const hit=overlaps(p.x,p.y,p.z);
    if(hit){
      const rise=hit.max[1]-p.y;
      if(p.ground&&rise>0&&rise<=0.45&&!overlaps(p.x,hit.max[1]+0.001,p.z)) p.y=hit.max[1]+0.001;
      else { p[axis]=old; if(axis==='x')p.vx=0; else p.vz=0; }
    }
  }
  p.ground=false;
  const oy=p.y; p.y+=p.vy*DT;
  const hit=overlaps(p.x,p.y,p.z);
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
export function raycastWorld(o:V3,d:V3,max=200){
  let t=max,n:V3=[0,1,0];
  for(const s of solids){const h=rayBox(o,d,s.min,s.max); if(h&&h.t<t){t=h.t;n=h.n;}}
  return {t,n};
}
export function visible(a:V3,b:V3){
  const d:V3=[b[0]-a[0],b[1]-a[1],b[2]-a[2]]; const l=Math.hypot(...d);
  return raycastWorld(a,[d[0]/l,d[1]/l,d[2]/l],l).t>=l-0.01;
}
export function hitPlayer(o:V3,d:V3,p:{x:number;y:number;z:number}){
  const body=rayBox(o,d,[p.x-0.3,p.y,p.z-0.3],[p.x+0.3,p.y+1.48,p.z+0.3]);
  const head=rayBox(o,d,[p.x-0.15,p.y+1.48,p.z-0.15],[p.x+0.15,p.y+1.82,p.z+0.15]);
  if(head&&(!body||head.t<=body.t)) return {t:head.t,head:true};
  return body?{t:body.t,head:false}:null;
}

type Pos={x:number;y:number;z:number};
/** Authoritative match. Runs inside the Durable Object online, and in the browser offline. */
export class Match {
  players:Player[]=[]; score:[number,number]=[0,0]; round=0; time=0;
  phase:'waiting'|'freeze'|'live'|'end'|'over'='waiting'; timer=0; events:Ev[]=[];
  private history:{time:number;pos:Map<number,Pos>}[]=[];
  size:number; private rng:()=>number;
  constructor(size:number, seed=Date.now()){
    this.size=size; let a=seed>>>0;
    this.rng=()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return((t^t>>>14)>>>0)/4294967296};
  }
  add(name:string,bot=false,team?:number):Player|null{
    const count=(t:number)=>this.players.filter(p=>p.team===t).length;
    const tm=team??(count(0)<=count(1)?0:1);
    if(count(tm)>=this.size) return null;
    let id=0; while(this.players.some(p=>p.id===id)) id++;
    const p:Player={id,team:tm,name,bot,x:0,y:0,z:0,vx:0,vy:0,vz:0,ground:true,yaw:0,pitch:0,hp:100,alive:false,
      ammo:MAG,cool:0,reload:0,heat:0,kills:0,deaths:0,damage:0,shots:0,hits:0,ack:0,connected:true};
    this.players.push(p); this.spawn(p); return p;
  }
  get full(){return this.players.length===this.size*2;}
  private spawn(p:Player){
    const slot=this.players.filter(q=>q.team===p.team).indexOf(p);
    const s=SPAWNS[p.team][Math.max(0,slot)%2];
    Object.assign(p,{x:s.x,y:0,z:s.z,vx:0,vy:0,vz:0,yaw:s.yaw,pitch:0,hp:100,alive:true,ammo:MAG,reload:0,cool:0,heat:0,ground:true});
  }
  startRound(){ this.round++; this.players.forEach(p=>this.spawn(p)); this.phase='freeze'; this.timer=3; this.history=[]; this.events.push({t:'start',round:this.round}); }
  restart(){ this.score=[0,0]; this.round=0; this.players.forEach(p=>{p.kills=p.deaths=p.damage=p.shots=p.hits=0}); this.startRound(); }
  /** apply one input command for one player (exactly DT of game time for that player) */
  apply(p:Player,c:Cmd){
    p.ack=c.seq;
    if(!Number.isFinite(c.yaw)||!Number.isFinite(c.pitch)) return;
    p.yaw=c.yaw; p.pitch=Math.max(-1.54,Math.min(1.54,c.pitch));
    p.cool=Math.max(0,p.cool-DT); p.heat=Math.max(0,p.heat-DT*2.6);
    if(p.reload>0){p.reload-=DT; if(p.reload<=0){p.reload=0;p.ammo=MAG;}}
    if(!p.alive||this.phase==='freeze') return;
    move(p,c);
    if((c.b&B_RELOAD)&&p.ammo<MAG&&!p.reload) p.reload=RELOAD;
    if((c.b&B_FIRE)&&this.phase==='live'&&p.cool<=1e-6&&!p.reload){
      if(p.ammo<=0){p.reload=RELOAD;return;}
      this.fire(p,c);
    }
  }
  private fire(p:Player,c:Cmd){
    p.ammo--; p.shots++; p.cool=FIRE_INTERVAL;
    const speed=Math.hypot(p.vx,p.vz);
    const spread=((c.b&B_ADS)?0.0025:0.011)+speed*0.004+(p.ground?0:0.05)+p.heat*0.022;
    p.heat=Math.min(1.2,p.heat+0.17);
    const a=this.rng()*Math.PI*2, r=Math.sqrt(this.rng())*spread;
    const d=dirFrom(p.yaw+Math.cos(a)*r, p.pitch+Math.sin(a)*r);
    const o:V3=[p.x,p.y+EYE,p.z];
    const wall=raycastWorld(o,d);
    // lag compensation: rewind targets to what the shooter saw, at most 250 ms
    const view=Math.max(this.time-0.25,Math.min(this.time,c.view??this.time));
    let best=wall.t,target:Player|null=null,head=false;
    for(const q of this.players){
      if(q.team===p.team||!q.alive) continue;
      const h=hitPlayer(o,d,this.past(q,view));
      if(h&&h.t<best){best=h.t;target=q;head=h.head;}
    }
    const e:V3=[o[0]+d[0]*best,o[1]+d[1]*best,o[2]+d[2]*best];
    this.events.push({t:'shot',id:p.id,o,e,n:wall.n,hit:target?target.id:-1,head});
    if(target){
      const falloff=Math.max(0.65,1-Math.max(0,best-18)/50);
      const dmg=Math.round(DAMAGE*(head?HEAD_MULT:1)*falloff);
      p.hits++; p.damage+=Math.min(dmg,target.hp); target.hp=Math.max(0,target.hp-dmg);
      this.events.push({t:'hurt',id:target.id,by:p.id,hp:target.hp,head});
      if(!target.hp){target.alive=false;target.deaths++;p.kills++;this.events.push({t:'kill',id:target.id,by:p.id,head});}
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
    if(this.phase==='waiting'){ if(this.full) this.startRound(); return; }
    this.timer-=dt;
    if(this.phase==='freeze'&&this.timer<=0){this.phase='live';this.timer=ROUND_TIME;}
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
      if(w>=0){this.phase='over';this.timer=12;this.events.push({t:'match',winner:w});} else this.startRound();
    } else if(this.phase==='over'&&this.timer<=0) this.restart();
  }
}
export const inBounds=(x:number,z:number)=>Math.abs(x)<BOUNDS.x&&Math.abs(z)<BOUNDS.z;

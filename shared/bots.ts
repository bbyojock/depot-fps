import type { V3, GameMap } from './map.ts';
import { WEAPONS, LIST } from './weapons.ts';
import type { Player, Cmd } from './sim.ts';
import { Match, visible, smoked, weaponOf, EYE, RADIUS, DT, B_FWD,B_BACK,B_LEFT,B_RIGHT,B_JUMP,B_FIRE,B_RELOAD,B_ADS,B_WALK } from './sim.ts';

/* ---------- navigation grid + A* (one per map) ---------- */
const CELL=0.5;
interface Nav{W:number;H:number;X:number;Z:number;walk:Uint8Array;cover:[number,number][]}
const navs=new Map<string,Nav>();
export function navOf(map:GameMap):Nav{
  let n=navs.get(map.id); if(n) return n;
  const W=Math.round(map.X*2/CELL), H=Math.round(map.Z*2/CELL), walk=new Uint8Array(W*H), r=RADIUS+0.04;
  const centre=(k:number):[number,number]=>[-map.X+(k%W+0.5)*CELL,-map.Z+(Math.floor(k/W)+0.5)*CELL];
  for(let k=0;k<W*H;k++){const [x,z]=centre(k);
    walk[k]=map.solids.some(s=>s.max[1]>0.45&&s.min[1]<1.8&&x+r>s.min[0]&&x-r<s.max[0]&&z+r>s.min[2]&&z-r<s.max[2])?0:1;}
  const cover:[number,number][]=[];
  for(let j=1;j<H-1;j+=2) for(let i=1;i<W-1;i+=2) if(walk[j*W+i]&&[j*W+i-2,j*W+i+2,(j-2)*W+i,(j+2)*W+i].some(k=>k>=0&&k<W*H&&!walk[k])) cover.push(centre(j*W+i));
  navs.set(map.id,n={W,H,X:map.X,Z:map.Z,walk,cover}); return n;
}
export function findPath(map:GameMap,x0:number,z0:number,x1:number,z1:number):[number,number][]{
  const {W,H,X,Z,walk}=navOf(map);
  const cell=(x:number,z:number)=>{
    const i=Math.max(0,Math.min(W-1,Math.floor((x+X)/CELL))), j=Math.max(0,Math.min(H-1,Math.floor((z+Z)/CELL)));
    if(walk[j*W+i]) return j*W+i;
    for(let r=1;r<8;r++) for(let a=-r;a<=r;a++) for(let b=-r;b<=r;b++){const k=(j+a)*W+i+b; if(walk[k]) return k;}
    return j*W+i;
  };
  const centre=(k:number):[number,number]=>[-X+(k%W+0.5)*CELL,-Z+(Math.floor(k/W)+0.5)*CELL];
  const start=cell(x0,z0), goal=cell(x1,z1);
  const g=new Float32Array(W*H).fill(Infinity), from=new Int32Array(W*H).fill(-1), done=new Uint8Array(W*H);
  const heap:[number,number][]=[[0,start]]; g[start]=0;
  const push=(e:[number,number])=>{heap.push(e);let i=heap.length-1;while(i){const p=(i-1)>>1;if(heap[p][0]<=heap[i][0])break;[heap[p],heap[i]]=[heap[i],heap[p]];i=p;}};
  const pop=()=>{const t=heap[0],l=heap.pop()!;if(heap.length){heap[0]=l;let i=0;for(;;){let a=i*2+1,m=i;if(a<heap.length&&heap[a][0]<heap[m][0])m=a;if(a+1<heap.length&&heap[a+1][0]<heap[m][0])m=a+1;if(m===i)break;[heap[m],heap[i]]=[heap[i],heap[m]];i=m;}}return t;};
  const gx=goal%W, gy=Math.floor(goal/W);
  while(heap.length){
    const [,k]=pop(); if(k===goal) break; if(done[k]) continue; done[k]=1;
    const i=k%W,j=Math.floor(k/W);
    for(let dj=-1;dj<=1;dj++) for(let di=-1;di<=1;di++){
      const a=i+di,b=j+dj; if((!di&&!dj)||a<0||b<0||a>=W||b>=H) continue;
      const n=b*W+a; if(!walk[n]||(di&&dj&&(!walk[j*W+a]||!walk[b*W+i]))) continue;
      const c=g[k]+(di&&dj?1.414:1);
      if(c<g[n]){g[n]=c;from[n]=k;push([c+Math.hypot(a-gx,b-gy),n]);}
    }
  }
  const path:[number,number][]=[];
  if(from[goal]<0) return path;
  for(let k=goal;k!==start&&k>=0;k=from[k]) path.push(centre(k));
  return path.reverse();
}

/* ---------- tactics ---------- */
export const DIFFICULTY={
  easy:  {react:0.65, turn:3.0, error:0.075, fov:1.6, burst:4, head:0.0},
  normal:{react:0.38, turn:5.5, error:0.038, fov:1.9, burst:6, head:0.12},
  hard:  {react:0.2,  turn:9.0, error:0.016, fov:2.2, burst:9, head:0.35},
};
export type Difficulty=keyof typeof DIFFICULTY;
export type Style='rusher'|'anchor'|'flanker';
/** shared sightings: what one bot sees, its teammates learn after a short delay */
export type Blackboard={seen:({x:number;z:number;t:number;id:number}|null)[]};
export const newBoard=():Blackboard=>({seen:[null,null]});

export class Bot {
  private path:[number,number][]=[]; private repath=0; private seenFor=0; private err:[number,number]=[0,0]; private errT=0;
  private strafe=1; private strafeT=0; private burst=0; private rest=0; private last:{x:number;z:number;t:number}|null=null;
  private goalKind=''; private tap=0; private stuck=0; private prev:[number,number]=[0,0]; private seq=0; private wasHp=100; private alarm=0;
  id:number; diff:Difficulty; style:Style; private board:Blackboard;
  constructor(id:number,diff:Difficulty,style:Style,board:Blackboard){this.id=id;this.diff=diff;this.style=style;this.board=board;}

  think(m:Match):Cmd{
    const me=m.players.find(p=>p.id===this.id)!; const D=DIFFICULTY[this.diff];
    const cmd:Cmd={seq:++this.seq,b:0,yaw:me.yaw,pitch:me.pitch,s:me.slot,view:m.time};
    const map=m.map; this.tap^=1;
    if(!me.alive||m.phase!=='live'){ this.path=[]; this.last=null; this.seenFor=0; if(m.phase==='freeze') this.board.seen[me.team]=null; return cmd; }
    const eye:V3=[me.x,me.y+EYE,me.z];
    if(me.hp<this.wasHp) this.alarm=1.2; this.wasHp=me.hp; this.alarm-=DT;
    // detection: field of view (wider when just hit) and line of sight
    let target:Player|null=null,best=1e9;
    for(const q of m.players){
      if(q.team===me.team||!q.alive) continue;
      const dx=q.x-me.x,dz=q.z-me.z,d=Math.hypot(dx,dz);
      const ang=Math.abs(wrap(Math.atan2(-dx,-dz)-me.yaw));
      if(ang>(this.alarm>0?Math.PI:D.fov/2)&&d>2) continue;
      if(me.blind>0.3) continue;
      if(!visible(map,eye,[q.x,q.y+1.55,q.z])&&!visible(map,eye,[q.x,q.y+0.9,q.z])) continue;
      if(d>2.5&&smoked(m.smokes,eye,[q.x,q.y+1.2,q.z])) continue;
      const mate=this.board.seen[me.team]; const score=d-(mate&&mate.id===q.id?5:0)-(100-q.hp)*0.05; // focus fire
      if(score<best){best=score;target=q;}
    }
    const mates=m.players.filter(p=>p.team===me.team&&p.alive);
    const foes=m.players.filter(p=>p.team!==me.team&&p.alive);
    if(target){
      this.seenFor+=DT; this.last={x:target.x,z:target.z,t:m.time};
      if(this.seenFor>D.react) this.board.seen[me.team]={x:target.x,z:target.z,t:m.time,id:target.id};
      const dist=Math.hypot(target.x-me.x,target.z-me.z);
      this.errT-=DT;
      if(this.errT<=0){this.errT=0.25;const s=D.error*Math.max(0.35,1.4-this.seenFor*0.5);this.err=[(Math.random()-0.5)*2*s,(Math.random()-0.5)*2*s];}
      const aimY=target.y+(Math.random()<D.head?1.62:1.15);
      const wy=Math.atan2(-(target.x-me.x),-(target.z-me.z))+this.err[0];
      const wp=Math.atan2(aimY-eye[1],dist)+this.err[1];
      turn(cmd,me,wy,wp,D.turn);
      const aimed=Math.abs(wrap(wy-cmd.yaw))<0.07&&Math.abs(wp-cmd.pitch)<0.07;
      this.rest-=DT;
      const empty=(i:number)=>!me.lo[i]||me.mag[i]+me.res[i]<=0;
      cmd.s=!empty(0)?0:!empty(1)?1:2;
      // switch to the sidearm mid-fight rather than reload, and never fire a rocket point blank
      if(cmd.s===0&&((me.mag[0]===0&&dist<12&&!empty(1))||(me.lo[0]==='rpg'&&dist<7))) cmd.s=1;
      if(dist<2) cmd.s=2;
      const w=weaponOf(me);
      if(this.seenFor>D.react&&aimed&&this.rest<=0&&(w.kind!=='melee'||dist<2.1)){
        if(w.auto) cmd.b|=B_FIRE; else if(this.tap) cmd.b|=B_FIRE;
        this.burst+=DT*10;
        if(this.burst>D.burst){this.burst=0;this.rest=0.18+Math.random()*0.3;}
      }
      if(cmd.s===2&&dist>1.6) cmd.b|=B_FWD;
      if(dist>14||(w.scope&&dist>5)) cmd.b|=B_ADS;
      // hurt or reloading with cover available: break line of sight
      if((me.hp<40&&this.style!=='rusher')||me.reload>0){
        if(this.goalKind!=='cover'||!this.path.length) this.goCover(m.map,me,target);
        this.follow(me,cmd,false);
      } else {
        this.strafeT-=DT; if(this.strafeT<=0){this.strafeT=0.3+Math.random()*0.7;this.strafe*=-1;}
        if(this.diff!=='easy') cmd.b|=this.strafe>0?B_RIGHT:B_LEFT;
        if(this.style==='rusher'&&dist>7) cmd.b|=B_FWD; else if(dist<3.5) cmd.b|=B_BACK;
      }
    } else {
      this.seenFor=0; this.burst=0;
      cmd.s=me.lo[0]&&me.mag[0]+me.res[0]>0?0:1;
      const held=weaponOf(me); if(me.mag[me.slot]<held.mag*0.6&&!me.reload) cmd.b|=B_RELOAD;
      // lob a grenade at a recently lost target
      const lost=this.last&&m.time-this.last.t>0.8&&m.time-this.last.t<2.5?this.last:null;
      if(lost&&this.diff!=='easy'&&me.mag[3]>0){const d=Math.hypot(lost.x-me.x,lost.z-me.z);
        if(d>6&&d<15){cmd.s=3; turn(cmd,me,Math.atan2(-(lost.x-me.x),-(lost.z-me.z)),0.12,D.turn);
          if(me.slot===3&&Math.abs(wrap(Math.atan2(-(lost.x-me.x),-(lost.z-me.z))-cmd.yaw))<0.1&&this.tap) cmd.b|=B_FIRE; return cmd; }}
      this.repath-=DT;
      const mate=this.board.seen[me.team];
      const intel=this.last&&m.time-this.last.t<5?this.last:mate&&m.time-mate.t<6&&m.time-mate.t>0.3?mate:null;
      const outnumbered=mates.length<foes.length;
      const hunting=m.timer<45||!outnumbered;
      if(this.repath<=0||!this.path.length){
        this.repath=1.5+Math.random();
        const sgn=me.team===0?1:-1;
        let gx:number,gz:number;
        if(intel&&!(this.style==='anchor'&&outnumbered)){
          const flank=this.style==='flanker'?(me.id%2?6:-6):0;
          gx=intel.x-(flank?sgn*2:0); gz=intel.z+flank; this.goalKind='hunt';
        } else if(this.style==='anchor'&&!hunting){ [gx,gz]=[-sgn*8,(me.id%2?1:-1)*3]; this.goalKind='hold'; }
        else {
          const lanes={rusher:0,anchor:5,flanker:(me.id%2?-11:11)};
          const q=foes[0]; const late=m.timer<60&&q;
          gx=late?q.x:sgn*(2+Math.random()*13); gz=late?q.z:lanes[this.style]+(Math.random()-0.5)*5; this.goalKind='patrol';
        }
        this.path=findPath(map,me.x,me.z,gx,gz);
      }
      this.follow(me,cmd,true);
      if(this.goalKind==='hold'&&this.path.length<2) turn(cmd,me,(me.team===0?-1:1)*Math.PI/2+Math.sin(m.time)*0.7,0,D.turn*0.3);
      if(intel&&Math.hypot(intel.x-me.x,intel.z-me.z)<6) cmd.b|=B_WALK;
    }
    // unstick
    if(cmd.b&(B_FWD|B_BACK|B_LEFT|B_RIGHT)){
      if(Math.hypot(me.x-this.prev[0],me.z-this.prev[1])<0.01) this.stuck+=DT; else this.stuck=0;
      if(this.stuck>0.5){cmd.b|=B_JUMP|B_LEFT;this.path=[];this.stuck=0;}
    }
    this.prev=[me.x,me.z];
    return cmd;
  }
  private goCover(map:GameMap,me:Player,foe:Player){
    let best:[number,number]|null=null,bs=1e9;
    for(const [x,z] of navOf(map).cover){
      const d=Math.hypot(x-me.x,z-me.z); if(d>9||d>=bs) continue;
      if(!visible(map,[foe.x,foe.y+EYE,foe.z],[x,1.3,z])){bs=d;best=[x,z];}
    }
    if(best){this.path=findPath(map,me.x,me.z,best[0],best[1]);this.goalKind='cover';}
  }
  /** steer along the path, choosing movement keys relative to current facing */
  private follow(me:Player,cmd:Cmd,face:boolean){
    while(this.path.length&&Math.hypot(this.path[0][0]-me.x,this.path[0][1]-me.z)<0.4) this.path.shift();
    if(!this.path.length) return;
    const [x,z]=this.path[Math.min(1,this.path.length-1)];
    const want=Math.atan2(-(x-me.x),-(z-me.z));
    if(face) turn(cmd,me,want,0,DIFFICULTY[this.diff].turn*0.8);
    const rel=wrap(want-cmd.yaw);
    if(Math.cos(rel)>0.35) cmd.b|=B_FWD; else if(Math.cos(rel)<-0.35) cmd.b|=B_BACK;
    if(Math.sin(rel)>0.35) cmd.b|=B_LEFT; else if(Math.sin(rel)<-0.35) cmd.b|=B_RIGHT;
  }
}
export const wrap=(a:number)=>Math.atan2(Math.sin(a),Math.cos(a));
function turn(cmd:Cmd,me:Player,yaw:number,pitch:number,rate:number){
  const k=rate*DT;
  cmd.yaw=me.yaw+Math.max(-k,Math.min(k,wrap(yaw-me.yaw)));
  cmd.pitch=me.pitch+Math.max(-k,Math.min(k,pitch-me.pitch));
}
export const STYLES:Style[]=['rusher','anchor','flanker'];
/** bots bring varied gear; tougher bots favour stronger guns */
export function botLoadout(diff:Difficulty):string[]{
  const pick=(slot:number,max:number)=>{const l=LIST.filter(w=>w.slot===slot&&w.price<=max&&w.id!=='rpg');return l[Math.floor(Math.random()*l.length)]?.id??'';};
  const max=diff==='easy'?1600:diff==='normal'?2600:3800;
  return [Math.random()<0.06&&diff!=='easy'?'rpg':pick(0,max),pick(1,max),'knife',Math.random()<0.75?'frag':pick(3,max),''];
}
export const known=(id:string)=>!!WEAPONS[id];

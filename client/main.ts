import * as THREE from 'three';
import { Renderer } from './renderer.ts';
import type { Quality } from './renderer.ts';
import { viewModel, avatar } from './models.ts';
import type { Avatar } from './models.ts';
import { Audio3D } from './audio.ts';
import { Net, online } from './net.ts';
import type { Snap } from './net.ts';
import { Match, move, visible, dirFrom, DT, EYE, MAG, FIRE_INTERVAL, B_FWD,B_BACK,B_LEFT,B_RIGHT,B_JUMP,B_FIRE,B_RELOAD,B_WALK,B_ADS } from '../shared/sim.ts';
import type { Cmd, Ev, Body } from '../shared/sim.ts';
import { Bot, newBoard, STYLES, wrap } from '../shared/bots.ts';
import type { Difficulty } from '../shared/bots.ts';
import type { V3 } from '../shared/map.ts';

const $=(id:string)=>document.getElementById(id)!;
const canvas=$('view') as HTMLCanvasElement;
const store={get:(k:string,d:string)=>{try{return localStorage.getItem(k)??d}catch{return d}},set:(k:string,v:string)=>{try{localStorage.setItem(k,v)}catch{}}};
const sel=(id:string)=>$(id) as unknown as HTMLSelectElement;
for(const id of ['name','mode','difficulty','quality','sens']){const e=sel(id);e.value=store.get(id,e.value);e.addEventListener('change',()=>store.set(id,e.value));}
if(!sel('name').value) sel('name').value='Player'+Math.floor(Math.random()*900+100);

interface View{id:number;team:number;name:string;x:number;y:number;z:number;yaw:number;pitch:number;hp:number;alive:boolean;ammo:number;reload:number;kills:number;deaths:number;damage:number;bot:boolean;connected:boolean;}
let renderer:Renderer, vm:ReturnType<typeof viewModel>;
const audio=new Audio3D(), avatars=new Map<number,Avatar&{team:number;step:number;last:V3}>();
let mode:'none'|'offline'|'online'='none', match:Match|null=null, bots:Bot[]=[], net:Net|null=null, myId=0;
let yaw=0,pitch=0, buttons=0, mouseFire=false, mouseAds=false, acc=0, lastT=performance.now(), seq=0, adsK=0, recoil=0, sway=[0,0], bob=0, stepDist=0, hitT=0, localCool=0, shake=0;
const local:Body={x:0,y:0,z:0,vx:0,vy:0,vz:0,ground:true};
let prevPos:V3=[0,0,0], pending:Cmd[]=[], unsent:Cmd[]=[], smooth=new THREE.Vector3(), snaps:Snap[]=[], clockOff=0, phase='waiting', timer=0, score:[number,number]=[0,0], views:View[]=[], needSync=true;
const feed:{text:string;t:number}[]=[]; let banner={text:'',t:0};
const debug={pose:null as null|{p:V3;yaw:number;pitch:number},autopilot:false,fps:0,frames:0,errorSum:0};

/* ---------- effects ---------- */
const fx:{o:THREE.Object3D;t:number;life:number;v?:THREE.Vector3}[]=[];
const tracerMat=new THREE.MeshBasicMaterial({color:new THREE.Color(9,5,1.6),transparent:true,blending:THREE.AdditiveBlending,depthWrite:false});
const sparkGeo=new THREE.BoxGeometry(0.012,0.012,0.012), tracerGeo=new THREE.BoxGeometry(0.012,0.012,1);
let decalMat:THREE.Material, muzzle:THREE.Mesh, flashT=0; const decals:THREE.Mesh[]=[];
/** effects write all three render targets, so they use small custom materials */
const glow=(r:number,g:number,b:number)=>renderer.material(null,{color:0x000000,rough:1,emissive:[r,g,b]});
let tracerM:THREE.Material, sparkM:THREE.Material, muzzleM:THREE.Material;
function addFx(o:THREE.Object3D,life:number,v?:THREE.Vector3){renderer.dynamicRoot.add(o);fx.push({o,t:0,life,v});}
function tracer(a:V3,b:V3){
  const A=new THREE.Vector3(...a),B=new THREE.Vector3(...b),len=A.distanceTo(B); if(len<1.5) return;
  const m=new THREE.Mesh(tracerGeo,tracerM); m.scale.z=Math.min(3.5,len-1); m.position.copy(A).lerp(B,0.55); m.lookAt(B); addFx(m,0.05);
}
function impact(p:V3,n:V3,flesh:boolean){
  for(let i=0;i<9;i++){const m=new THREE.Mesh(sparkGeo,flesh?decalMat:sparkM);m.position.set(...p);
    addFx(m,0.25+Math.random()*0.25,new THREE.Vector3(n[0]*2+(Math.random()-0.5)*3,n[1]*2+Math.random()*2,n[2]*2+(Math.random()-0.5)*3));}
  if(flesh) return;
  const d=new THREE.Mesh(new THREE.CircleGeometry(0.028+Math.random()*0.012,9),decalMat);
  d.position.set(p[0]+n[0]*0.006,p[1]+n[1]*0.006,p[2]+n[2]*0.006); d.lookAt(d.position.x+n[0],d.position.y+n[1],d.position.z+n[2]);
  renderer.dynamicRoot.add(d); decals.push(d); if(decals.length>120){const old=decals.shift()!;renderer.dynamicRoot.remove(old);old.geometry.dispose();}
}
function muzzleFlash(){ flashT=0.05; recoil=Math.min(1,recoil+0.55); pitch+=0.0075; yaw+=(Math.random()-0.5)*0.006; audio.shot(null); }

function nameOf(id:number){return views.find(v=>v.id===id)?.name??'?';}
function onEvent(e:Ev){
  if(e.t==='shot'){
    const mine=e.id===myId;
    let from=e.o;
    if(mine){const m=vm.weapon.localToWorld(vm.muzzle.clone()); from=[m.x,m.y,m.z];}
    else { const d=dirFrom(views.find(v=>v.id===e.id)?.yaw??0,0); from=[e.o[0]+d[0]*0.6,e.o[1]-0.25,e.o[2]+d[2]*0.6]; audio.shot(e.o); const a=avatars.get(e.id); if(a) a.step=0; }
    tracer(from,e.e);
    const miss=Math.abs(e.e[0])<60; if(miss){impact(e.e,e.n,e.hit>=0); if(e.hit<0) audio.impact(e.e);}
  } else if(e.t==='hurt'){
    if(e.by===myId){hitT=0.14;audio.hit(e.head);} if(e.id===myId){renderer.damage=Math.min(1,renderer.damage+0.55);shake=0.03;}
  } else if(e.t==='kill'){ feed.push({text:`${nameOf(e.by)}  ${e.head?'⌖':'▸'}  ${nameOf(e.id)}`,t:5}); }
  else if(e.t==='round'){ const mine=views.find(v=>v.id===myId)?.team; banner={text:e.winner<0?'무승부':e.winner===mine?'라운드 승리':'라운드 패배',t:3.5}; audio.cue(e.winner===mine); }
  else if(e.t==='start'){ banner={text:`라운드 ${e.round}`,t:2}; decals.splice(0).forEach(d=>renderer.dynamicRoot.remove(d)); needSync=true; }
  else if(e.t==='match'){ const mine=views.find(v=>v.id===myId)?.team; banner={text:e.winner===mine?'매치 승리':'매치 패배',t:10}; audio.cue(e.winner===mine); }
}

/* ---------- sessions ---------- */
function resetSession(){
  avatars.forEach(a=>renderer.dynamicRoot.remove(a.root)); avatars.clear(); pending=[];unsent=[];snaps=[];feed.length=0;banner.t=0;needSync=true;seq=0;views=[];
}
function startOffline(size:number,diff:Difficulty){
  resetSession(); mode='offline'; match=new Match(size); const board=newBoard(); bots=[];
  myId=match.add(sel('name').value,false,0)!.id;
  for(let i=1;i<size*2;i++){
    const team=i<size?0:1; const p=match.add(team===0?'아군 봇':`적 봇 ${i-size+1}`,true,team)!;
    bots.push(new Bot(p.id,team===0?'normal':diff,STYLES[(i+Math.floor(Math.random()*3))%3],board));
  }
  play();
}
async function startOnline(how:{quick:number}|{create:number}|{join:string}){
  resetSession(); $('status').textContent='서버에 연결 중…';
  net=new Net(); net.onStatus=s=>{$('net').textContent=s}; net.onFail=s=>{toMenu();$('status').textContent=s};
  net.onWelcome=()=>{myId=net!.id;pending=[];needSync=true;};
  net.onSnap=onSnap;
  try{await net.start(sel('name').value,how); mode='online'; $('status').textContent=''; play();}
  catch(e){$('status').textContent=String((e as Error).message);}
}
function onSnap(s:Snap){
  snaps.push(s); if(snaps.length>60) snaps.shift();
  const now=performance.now()/1000; const off=s.time-now; clockOff=snaps.length<3||Math.abs(off-clockOff)>0.5?off:clockOff+(off-clockOff)*0.05;
  phase=s.phase;timer=s.timer;score=s.score;
  views=s.p.map(p=>({id:p.i,team:p.tm,name:p.n,x:p.x,y:p.y,z:p.z,yaw:p.yw,pitch:p.pt,hp:p.hp,alive:p.al,ammo:p.am,reload:p.rl,kills:p.k,deaths:p.d,damage:p.dm,bot:p.b,connected:p.c}));
  const me=s.p.find(p=>p.i===myId);
  if(me){
    // reconciliation: rewind to the server state and replay inputs it has not seen yet
    const before=new THREE.Vector3(local.x,local.y,local.z);
    Object.assign(local,{x:me.x,y:me.y,z:me.z,vx:me.vx,vy:me.vy,vz:me.vz,ground:me.g});
    pending=pending.filter(c=>c.seq>me.ack);
    if(me.al&&s.phase!=='freeze') for(const c of pending) move(local,c);
    const err=before.sub(new THREE.Vector3(local.x,local.y,local.z));
    if(needSync||err.length()>1.5){smooth.set(0,0,0); if(needSync){yaw=me.yw;pitch=me.pt;needSync=false;} prevPos=[local.x,local.y,local.z];}
    else {smooth.add(err); prevPos=[prevPos[0]-err.x,prevPos[1]-err.y,prevPos[2]-err.z]; debug.errorSum+=err.length();}
  }
  s.ev.forEach(onEvent);
}
function play(){ $('menu').hidden=true; $('hud').hidden=false; audio.start(); lock(); }
// embedded frames may refuse pointer lock: fall back to steering with the mouse over the canvas (Esc opens the menu)
let freeLook=false;
const active=()=>document.pointerLockElement===canvas||(freeLook&&$('pause').hidden);
function noLock(){ freeLook=true; $('pause').hidden=true; $('net').textContent='마우스 잠금 불가: 화면 위 마우스 이동으로 시점, Esc 로 메뉴'; }
function lock(){ $('pause').hidden=true; try{ const p:any=canvas.requestPointerLock?.(); p?.catch?.(noLock); }catch{noLock();} }
document.addEventListener('pointerlockerror',noLock);
addEventListener('keydown',e=>{if(e.code==='Escape'&&freeLook&&mode!=='none')$('pause').hidden=!$('pause').hidden;});
function toMenu(){ net?.leave(); net=null; match=null; mode='none'; document.exitPointerLock?.(); $('menu').hidden=false; $('hud').hidden=true; $('pause').hidden=true; $('net').textContent=''; checkOnline(); }

/* ---------- input ---------- */
const KEY:Record<string,number>={KeyW:B_FWD,KeyS:B_BACK,KeyA:B_LEFT,KeyD:B_RIGHT,Space:B_JUMP,KeyR:B_RELOAD,ShiftLeft:B_WALK};
addEventListener('keydown',e=>{if(mode==='none')return; if(e.code==='Tab'){e.preventDefault();$('board').hidden=false;} if(e.code==='Space')e.preventDefault(); buttons|=KEY[e.code]??0;
  if(e.code==='KeyF'&&mode==='online') net!.send({t:'fill'});});
addEventListener('keyup',e=>{if(e.code==='Tab')$('board').hidden=true; buttons&=~(KEY[e.code]??0);});
addEventListener('blur',()=>{buttons=0;mouseFire=mouseAds=false;});
addEventListener('mousemove',e=>{if(!active()||(freeLook&&e.target!==canvas))return; const s=0.0022*Number(sel('sens').value)*(1-adsK*0.4);
  yaw-=e.movementX*s; pitch=Math.max(-1.54,Math.min(1.54,pitch-e.movementY*s)); sway[0]+=e.movementX*0.00012; sway[1]+=e.movementY*0.00012;});
canvas.addEventListener('mousedown',e=>{if(mode==='none')return; if(!active()){lock();return;} if(e.button===0)mouseFire=true; if(e.button===2)mouseAds=true;});
addEventListener('mouseup',e=>{if(e.button===0)mouseFire=false; if(e.button===2)mouseAds=false;});
addEventListener('contextmenu',e=>e.preventDefault());
document.addEventListener('pointerlockchange',()=>{if(document.pointerLockElement===canvas)freeLook=false; $('pause').hidden=document.pointerLockElement===canvas||mode==='none'; if($('pause').hidden===false){buttons=0;mouseFire=mouseAds=false;}});
$('resume').onclick=lock; $('quit').onclick=toMenu;
$('offline').onclick=()=>startOffline(Number(sel('mode').value),sel('difficulty').value as Difficulty);
$('quick').onclick=()=>startOnline({quick:Number(sel('mode').value)});
$('create').onclick=()=>startOnline({create:Number(sel('mode').value)});
$('join').onclick=()=>startOnline({join:sel('code').value.trim().toUpperCase()});

async function checkOnline(){
  const ok=await online();
  for(const id of ['quick','create','join']) ($(id) as HTMLButtonElement).disabled=!ok;
  $('server').textContent=ok?'온라인 서버 연결됨':'온라인 서버에 연결할 수 없습니다. 오프라인 봇전은 가능합니다.';
}
addEventListener('online',checkOnline); addEventListener('offline',checkOnline);

/* ---------- fixed-step simulation ---------- */
function step(){
  let b=buttons; if(mouseFire)b|=B_FIRE; if(mouseAds)b|=B_ADS;
  if(!active()&&!debug.autopilot) b=0;
  const me=views.find(v=>v.id===myId);
  const cmd:Cmd={seq:++seq,b,yaw,pitch};
  prevPos=[local.x,local.y,local.z];
  localCool=Math.max(0,localCool-DT);
  const canFire=me&&me.alive&&phase==='live'&&me.ammo>0&&!me.reload&&localCool<=1e-6;
  if(match){
    const p=match.players.find(q=>q.id===myId)!;
    cmd.view=match.time;
    if((b&B_FIRE)&&canFire){muzzleFlash();localCool=FIRE_INTERVAL;}
    const hadReload=p.reload; match.apply(p,cmd); if(!hadReload&&p.reload) audio.reload();
    for(const bt of bots) match.apply(match.players.find(q=>q.id===bt.id)!,bt.think(match));
    match.tick(DT);
    Object.assign(local,{x:p.x,y:p.y,z:p.z,vx:p.vx,vy:p.vy,vz:p.vz,ground:p.ground});
    phase=match.phase;timer=match.timer;score=match.score;
    views=match.players.map(q=>({id:q.id,team:q.team,name:q.name,x:q.x,y:q.y,z:q.z,yaw:q.yaw,pitch:q.pitch,hp:q.hp,alive:q.alive,ammo:q.ammo,reload:q.reload,kills:q.kills,deaths:q.deaths,damage:q.damage,bot:q.bot,connected:true}));
    const ev=match.events; match.events=[];
    ev.forEach(e=>{onEvent(e); if(e.t==='start'){const n=match!.players.find(q=>q.id===myId)!;yaw=n.yaw;pitch=0;Object.assign(local,{x:n.x,y:n.y,z:n.z});prevPos=[n.x,n.y,n.z];}});
  } else if(net&&me){
    cmd.view=performance.now()/1000+clockOff-0.1;
    if(me.alive&&phase!=='freeze'){move(local,cmd); if((b&B_FIRE)&&canFire){muzzleFlash();localCool=FIRE_INTERVAL;} if((b&B_RELOAD)&&me.ammo<MAG&&!me.reload&&!(pending.at(-1)?.b??0&B_RELOAD)) audio.reload();}
    pending.push(cmd); unsent.push(cmd); if(pending.length>120) pending.shift();
    if(unsent.length>=2){net.send({t:'cmds',c:unsent});unsent=[];}
  }
  const moved=Math.hypot(local.x-prevPos[0],local.z-prevPos[2]);
  if(local.ground&&moved<0.2){stepDist+=moved; if(stepDist>2.1){stepDist=0; if(!(b&(B_WALK|B_ADS))) audio.step(null,local.x,local.y,local.z);}}
}

/* ---------- remote players ---------- */
function remoteState(v:View):View{
  if(mode!=='online') return v;
  const t=performance.now()/1000+clockOff-0.1;
  for(let i=snaps.length-1;i>0;i--){
    const a=snaps[i-1],b=snaps[i]; if(a.time<=t){
      const pa=a.p.find(p=>p.i===v.id),pb=b.p.find(p=>p.i===v.id); if(!pa||!pb) break;
      const k=Math.min(1,(t-a.time)/(b.time-a.time||1));
      const far=Math.hypot(pb.x-pa.x,pb.z-pa.z)>3; const q=far?1:k;
      return {...v,x:pa.x+(pb.x-pa.x)*q,y:pa.y+(pb.y-pa.y)*q,z:pa.z+(pb.z-pa.z)*q,yaw:pa.yw+wrap(pb.yw-pa.yw)*k,pitch:pa.pt+(pb.pt-pa.pt)*k};
    }
  }
  return v;
}
function updateAvatars(dt:number){
  for(const [id,a] of avatars) if(!views.some(v=>v.id===id)){renderer.dynamicRoot.remove(a.root);avatars.delete(id);}
  for(const raw of views){
    if(raw.id===myId) continue;
    const v=remoteState(raw);
    let a=avatars.get(v.id);
    if(!a||a.team!==v.team){ if(a)renderer.dynamicRoot.remove(a.root); a={...avatar(renderer,v.team),team:v.team,step:0,last:[v.x,v.y,v.z] as V3}; avatars.set(v.id,a); renderer.dynamicRoot.add(a.root); }
    const d=Math.hypot(v.x-a.last[0],v.z-a.last[2]); a.last=[v.x,v.y,v.z];
    a.phase+=d<1?d*3.2:0; const amp=Math.min(1,d/dt/4);
    a.root.position.set(v.x,v.y,v.z); a.root.rotation.y=v.yaw;
    a.fall=v.alive?0:Math.min(1,a.fall+dt*2.6);
    a.root.rotation.x=a.fall*a.fall*1.5; a.root.position.y+=a.fall*0.16;
    a.legs.forEach((l,i)=>{const s=Math.sin(a!.phase+i*Math.PI);l.rotation.x=s*0.65*amp;a!.knees[i].rotation.x=-Math.max(0,Math.cos(a!.phase+i*Math.PI))*0.9*amp;});
    a.torso.position.y=0.92+Math.abs(Math.cos(a.phase))*0.03*amp; a.torso.rotation.x=v.pitch*0.5;
    if(d<1&&v.alive){a.step+=d; if(a.step>2.1){a.step=0; if(d/dt>3) audio.step([v.x,v.y,v.z],v.x,v.y,v.z);}}
  }
}

/* ---------- HUD ---------- */
let hudT=0;
const esc=(s:string)=>s.replace(/[&<>"]/g,c=>`&#${c.charCodeAt(0)};`);
function hud(dt:number){
  hitT-=dt; $('hit').style.opacity=hitT>0?'1':'0'; banner.t-=dt; feed.forEach(f=>f.t-=dt); while(feed.length&&feed[0].t<=0) feed.shift();
  hudT-=dt; if(hudT>0) return; hudT=0.1;
  const me=views.find(v=>v.id===myId); if(!me) return;
  $('hp').textContent=String(me.hp); $('ammo').textContent=me.reload?'재장전':`${me.ammo} / ${MAG}`;
  $('score').textContent=`${score[me.team]}  :  ${score[1-me.team]}`;
  $('timer').textContent=phase==='live'?`${Math.floor(Math.max(0,timer)/60)}:${String(Math.floor(Math.max(0,timer)%60)).padStart(2,'0')}`:phase==='freeze'?`시작 ${Math.ceil(timer)}`:phase==='waiting'?'대기 중':'';
  $('banner').textContent=banner.t>0?banner.text:!me.alive&&phase==='live'?'사망 (다음 라운드에 부활)':'';
  $('feed').innerHTML=feed.map(f=>`<div>${esc(f.text)}</div>`).join('');
  $('room').textContent=net&&mode==='online'?`방 ${net.code} · ${views.length}/${net.size*2}명 · ${Math.round(net.ping)} ms${phase==='waiting'?' · F 키: 빈자리를 봇으로 채우기':''}`:'오프라인';
  $('perf').textContent=`${Math.round(debug.fps)} fps · ${renderer.drawCalls} draws · ${Math.round(renderer.dynScale*100)}%`;
  $('board').innerHTML='<table><tr><th>팀</th><th>이름</th><th>킬</th><th>데스</th><th>피해</th></tr>'+[...views].sort((a,b)=>a.team-b.team||b.kills-a.kills).map(v=>`<tr class="t${v.team}"><td>${v.team===me.team?'아군':'적'} ${score[v.team]}</td><td>${esc(v.name)}${v.connected?'':' (끊김)'}</td><td>${v.kills}</td><td>${v.deaths}</td><td>${v.damage}</td></tr>`).join('')+'</table>';
}
function teamTags(){
  const me=views.find(v=>v.id===myId), box=$('tags'); let html='';
  if(me) for(const v of views){
    if(v.id===myId||v.team!==me.team||!v.alive) continue; const a=avatars.get(v.id); if(!a) continue;
    const p=a.root.position.clone().add(new THREE.Vector3(0,2.05,0)).project(renderer.camera); if(p.z>1) continue;
    html+=`<span style="left:${(p.x*0.5+0.5)*100}%;top:${(0.5-p.y*0.5)*100}%">▼ ${esc(v.name)}</span>`;
  }
  box.innerHTML=html;
}

/* ---------- frame ---------- */
let perfT=0, perfN=0, slow=0, fast=0;
function frame(now:number){
  requestAnimationFrame(frame);
  const dt=Math.min(0.1,(now-lastT)/1000); lastT=now; debug.frames++;
  perfT+=dt; perfN++;
  if(perfT>1){
    debug.fps=perfN/perfT; perfT=0;perfN=0;
    // adaptive resolution: trade pixels for frame rate, never below 60%
    if(!debug.pose&&document.visibilityState==='visible'){
      slow=debug.fps<50?slow+1:0; fast=debug.fps>58?fast+1:0;
      if(slow>=3&&renderer.dynScale>0.6){renderer.dynScale-=0.1;renderer.resize();slow=0;}
      if(fast>=8&&renderer.dynScale<1){renderer.dynScale+=0.1;renderer.resize();fast=0;}
    }
  }
  const cam=renderer.camera;
  if(mode!=='none'){
    const paused=mode==='offline'&&!$('pause').hidden&&!debug.autopilot;
    if(!paused){acc+=dt; let n=0; while(acc>=DT&&n++<8){step();acc-=DT;} if(n>=8)acc=0;}
    updateAvatars(dt);
    const me=views.find(v=>v.id===myId), k=acc/DT;
    smooth.multiplyScalar(Math.exp(-dt*12));
    const ex=prevPos[0]+(local.x-prevPos[0])*k+smooth.x, ey=prevPos[1]+(local.y-prevPos[1])*k+smooth.y, ez=prevPos[2]+(local.z-prevPos[2])*k+smooth.z;
    const dead=me&&!me.alive;
    cam.position.set(ex,ey+(dead?0.35:EYE),ez); shake*=Math.exp(-dt*9);
    cam.rotation.set(pitch,yaw,dead?0.35:(Math.random()-0.5)*shake);
    adsK+=((mouseAds&&!dead?1:0)-adsK)*Math.min(1,dt*14);
    const fov=78-adsK*24; if(Math.abs(cam.fov-fov)>0.01){cam.fov=fov;cam.updateProjectionMatrix();}
    const speed=Math.hypot(local.vx,local.vz); bob+=speed*dt*1.7; recoil*=Math.exp(-dt*13); sway[0]*=Math.exp(-dt*9); sway[1]*=Math.exp(-dt*9);
    const rl=me?.reload?Math.sin(Math.PI*Math.min(1,1-me.reload/1.9)):0, bk=Math.min(1,speed/5)*(1-adsK*0.9);
    vm.root.visible=!dead;
    vm.root.position.set((0.17-sway[0]+Math.sin(bob)*0.006*bk)*(1-adsK), -0.16+sway[1]-Math.abs(Math.cos(bob))*0.008*bk-rl*0.12-(1-adsK)*0.0 -adsK*(-0.058)-adsK*0.0, -0.36+recoil*0.045+adsK*0.06);
    vm.root.rotation.set(recoil*0.06-rl*0.5, (1-adsK)*0.035+sway[0]*0.6, rl*0.6);
    if(adsK>0.99) vm.root.position.y=-0.102;
    audio.listener([cam.position.x,cam.position.y,cam.position.z],yaw);
    $('cross').style.opacity=adsK>0.5||dead?'0':'1';
    teamTags(); hud(dt);
  } else {
    const t=now/1000*0.05; cam.position.set(Math.sin(t)*9-6,2.3,7+Math.cos(t)*1.5); cam.lookAt(2,1.4,-2); vm.root.visible=false;
  }
  if(debug.pose){cam.position.set(...debug.pose.p);cam.rotation.set(debug.pose.pitch,debug.pose.yaw,0);vm.root.visible=true;vm.root.position.set(0.17,-0.16,-0.36);vm.root.rotation.set(0,0.035,0);}
  cam.updateMatrixWorld();
  renderer.viewRoot.position.copy(cam.position); renderer.viewRoot.quaternion.copy(cam.quaternion); renderer.viewRoot.updateMatrixWorld(true);
  // view model is lit at its true world position; muzzle flash and particles
  flashT-=dt; muzzle.visible=flashT>0&&vm.root.visible;
  if(flashT>0){muzzle.rotation.z=Math.random()*6; const m=vm.weapon.localToWorld(vm.muzzle.clone()); renderer.flash.set(m.x,m.y,m.z,9);} else renderer.flash.w=0;
  for(let i=fx.length-1;i>=0;i--){const f=fx[i];f.t+=dt; if(f.v){f.v.y-=9*dt;f.o.position.addScaledVector(f.v,dt);} if(f.t>f.life){renderer.dynamicRoot.remove(f.o);fx.splice(i,1);}}
  renderer.damage*=Math.exp(-dt*3);
  renderer.render(dt);
}

async function boot(){
  const q=sel('quality').value as Quality;
  try{renderer=new Renderer(canvas,q);}catch{$('status').textContent='WebGL 2를 사용할 수 없는 브라우저입니다.';return;}
  if(!renderer.gl.capabilities.isWebGL2){$('status').textContent='WebGL 2가 필요합니다.';return;}
  checkOnline();
  await renderer.load((f,msg)=>$('status').textContent=`${msg} 불러오는 중 ${Math.round(f*100)}%`);
  $('status').textContent='';
  vm=viewModel(renderer); renderer.viewRoot.add(vm.root); renderer.viewRoot.traverse(o=>o.frustumCulled=false);
  decalMat=renderer.material(null,{color:0x0b0a09,rough:0.9});
  tracerM=glow(9,5,1.6); sparkM=glow(7,3,0.6); muzzleM=glow(30,15,4);
  const star=new THREE.Shape(); for(let i=0;i<10;i++){const a=i/10*Math.PI*2,r=i%2?0.018:0.07; star[i?'lineTo':'moveTo'](Math.cos(a)*r,Math.sin(a)*r);}
  muzzle=new THREE.Mesh(new THREE.ShapeGeometry(star),muzzleM); (muzzleM as THREE.ShaderMaterial).side=THREE.DoubleSide; muzzle.position.copy(vm.muzzle); vm.weapon.add(muzzle);
  renderer.resize(); addEventListener('resize',()=>renderer.resize());
  sel('quality').addEventListener('change',()=>location.reload());
  ($('offline') as HTMLButtonElement).disabled=false;
  (window as any).__game={debug,renderer,state:()=>({mode,phase,timer,score,views,myId,local:{...local},ping:net?.ping,code:net?.code}),
    drop:()=>net?.ws.close(),raw:(m:unknown)=>net?.send(m),input:(b:number,y?:number,p?:number)=>{buttons=b;if(y!==undefined)yaw=y;if(p!==undefined)pitch=p;},fire:(v:boolean)=>{mouseFire=v},startOffline,startOnline};
  requestAnimationFrame(frame);
}
boot().catch(e=>{console.error(e);$('status').textContent='불러오기 실패: '+e.message;});
if('serviceWorker' in navigator && !(import.meta as any).env.DEV) navigator.serviceWorker.register('./sw.js').catch(()=>{});

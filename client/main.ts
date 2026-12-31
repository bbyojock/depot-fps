import * as THREE from 'three';
import { Renderer } from './renderer.ts';
import type { Quality } from './renderer.ts';
import { viewModel, weaponModel, avatar, setWeapon } from './models.ts';
import type { Avatar, ViewModel } from './models.ts';
import { createTouch, isTouch } from './touch.ts';
import { Audio3D } from './audio.ts';
import { Puffs } from './fx.ts';
import { Net, online, account } from './net.ts';
import type { Snap, Account } from './net.ts';
import { Match, move, visible, dirFrom, weaponOf, DT, EYE, B_FWD,B_BACK,B_LEFT,B_RIGHT,B_JUMP,B_FIRE,B_RELOAD,B_WALK,B_ADS } from '../shared/sim.ts';
import type { Cmd, Ev, Body } from '../shared/sim.ts';
import { Bot, newBoard, botLoadout, STYLES, wrap } from '../shared/bots.ts';
import type { Difficulty } from '../shared/bots.ts';
import { getMap, isWet, MAP_IDS, MAP_NAMES } from '../shared/map.ts';
import type { V3 } from '../shared/map.ts';
import { LIST, WEAPONS, SLOT_NAMES, DEFAULT_LOADOUT, cleanLoadout, WIN_CREDITS } from '../shared/weapons.ts';

const $=(id:string)=>document.getElementById(id)!;
const canvas=$('view') as HTMLCanvasElement;
const store={get:(k:string,d:string)=>{try{return localStorage.getItem(k)??d}catch{return d}},set:(k:string,v:string)=>{try{localStorage.setItem(k,v)}catch{}}};
const sel=(id:string)=>$(id) as unknown as HTMLSelectElement;
for(const id of ['name','mode','difficulty','quality','sens']){const e=sel(id);e.value=store.get(id,e.value);e.addEventListener('change',()=>store.set(id,e.value));}
if(isTouch){document.body.classList.add('touch'); if(!store.get('quality','')) sel('quality').value='low';}
if(!sel('name').value) sel('name').value='Player'+Math.floor(Math.random()*900+100);

interface View{id:number;team:number;name:string;x:number;y:number;z:number;yaw:number;pitch:number;hp:number;alive:boolean;lo:string[];mag:number[];res:number[];slot:number;blind:number;reload:number;kills:number;deaths:number;damage:number;bot:boolean;connected:boolean;}
let renderer:Renderer, vm:ViewModel, vmId='', puffs:Puffs;
let slot=0, lastSlot=1, swapT=0, throwT=0, swingT=0, trigger=false, flashK=0, loadedMap='', loadingMap='', votes:Record<number,string>={}, weights:number[]=MAP_IDS.map(()=>1);
let projectiles:{id:number;k:string;p:V3;v:V3;st:boolean}[]=[], smokes:{p:V3;t:number}[]=[];
const projMeshes=new Map<number,THREE.Group>(); let me3:(Avatar&{team:number})|null=null, rippleI=0, smokeT=0;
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
function muzzleFlash(id:string){ const w=WEAPONS[id]; flashT=0.05; recoil=Math.min(1.6,recoil+0.5*w.kick); pitch=Math.min(1.54,pitch+0.0072*w.kick); yaw+=(Math.random()-0.5)*0.006*w.kick; audio.shot(null,id); }
function ripple(x:number,z:number,y:number,a=1){ if(y<0.08&&isWet(renderer.map,x,z)){ renderer.ripples[rippleI++%8].set(x,z,0,a); } }
function explosion(p:V3){
  const at=new THREE.Vector3(...p); audio.boom(p);
  for(let i=0;i<14;i++) puffs.add(at,[14,6,1.4],0.3+Math.random()*0.25,0.4,2.2+Math.random(),0.9,new THREE.Vector3((Math.random()-0.5)*9,Math.random()*6,(Math.random()-0.5)*9),true);
  for(let i=0;i<18;i++) puffs.add(at,[0.09,0.085,0.08],1.6+Math.random(),0.6,2.8,0.75,new THREE.Vector3((Math.random()-0.5)*7,Math.random()*4,(Math.random()-0.5)*7));
  const d=Math.hypot(p[0]-local.x,p[2]-local.z); shake=Math.max(shake,Math.max(0,0.09-d*0.006)); flashT=0.001;
}

function nameOf(id:number){return views.find(v=>v.id===id)?.name??'?';}
function onEvent(e:Ev){
  if(e.t==='shot'){
    const mine=e.id===myId; let from=e.o;
    if(mine){const m=vm.weapon.localToWorld(vm.muzzle.clone()); from=[m.x,m.y,m.z];}
    else { const d=dirFrom(views.find(v=>v.id===e.id)?.yaw??0,0); from=[e.o[0]+d[0]*0.6,e.o[1]-0.25,e.o[2]+d[2]*0.6]; audio.shot(e.o,e.w); }
    e.e.forEach((end,i)=>{ if(i<3) tracer(from,end); const n=e.n[i]; const solid=n[0]||n[1]||n[2];
      if(solid){ if(Math.abs(end[0])<60&&Math.abs(end[2])<60&&end[1]<30){impact(end,n,false); if(!i) audio.impact(end); ripple(end[0],end[2],end[1],0.7);} } else if(e.hit>=0&&e.hit!==myId) impact(end,[0,1,0],true); });
  } else if(e.t==='swing'){ if(e.id!==myId){const v=views.find(v=>v.id===e.id); if(v) audio.swing([v.x,v.y+1.2,v.z]);} }
  else if(e.t==='throw'){ if(e.id!==myId){const v=views.find(v=>v.id===e.id); if(v){ if(e.w==='rpg') audio.shot([v.x,v.y+1.4,v.z],'rpg'); else audio.toss([v.x,v.y+1.4,v.z]);}} }
  else if(e.t==='boom') explosion(e.p);
  else if(e.t==='smoke') audio.hiss(e.p);
  else if(e.t==='flash'){
    audio.boom(e.p); puffs.add(new THREE.Vector3(...e.p),[40,40,40],0.15,1,4,1,new THREE.Vector3(),true);
    const eye:V3=[local.x,local.y+EYE,local.z], me=views.find(v=>v.id===myId);
    if(me?.alive&&visible(renderer.map,eye,e.p)){ const d=[e.p[0]-eye[0],e.p[1]-eye[1],e.p[2]-eye[2]], l=Math.hypot(...d)||1, f=dirFrom(yaw,pitch);
      const k=Math.max(0,1-l/28)*((f[0]*d[0]+f[1]*d[1]+f[2]*d[2])/l>0.3?1.25:0.35); flashK=Math.max(flashK,Math.min(1.2,k)); audio.ring(Math.min(1,k)); }
  }
  else if(e.t==='hurt'){
    if(e.by===myId&&e.id!==myId){hitT=0.14;audio.hit(e.head);} if(e.id===myId){renderer.damage=Math.min(1,renderer.damage+0.55);shake=Math.max(shake,0.03);}
  } else if(e.t==='kill'){ feed.push({text:`${nameOf(e.by)}  [${WEAPONS[e.w]?.name??e.w}]${e.head?' ⌖':''}  ${nameOf(e.id)}`,t:5}); }
  else if(e.t==='round'){ const mine=views.find(v=>v.id===myId)?.team; banner={text:e.winner<0?'무승부':e.winner===mine?'라운드 승리':'라운드 패배',t:3.5}; audio.cue(e.winner===mine); }
  else if(e.t==='start'){ banner={text:`라운드 ${e.round} · ${renderer.map.name}`,t:2.5}; decals.splice(0).forEach(d=>renderer.dynamicRoot.remove(d)); puffs.clear(); flashK=0; needSync=true; slot=0; lastSlot=1; }
  else if(e.t==='match'){ const mine=views.find(v=>v.id===myId)?.team; banner={text:e.winner===mine?'매치 승리':'매치 패배',t:9}; audio.cue(e.winner===mine); }
}

/* ---------- map vote and loading ---------- */
function ensureMap(id:string){
  if(!renderer||loadedMap===id||loadingMap) return;
  loadingMap=id;
  renderer.loadMap(id).then(()=>{loadedMap=id;loadingMap=''; audio.map=renderer.map; puffs.clear(); decals.splice(0).forEach(d=>renderer.dynamicRoot.remove(d));
    if(mode==='offline') match!.ready.add(myId); else if(mode==='online') net!.send({t:'ready',map:id});})
   .catch(e=>{loadingMap='';$('net').textContent='맵을 불러오지 못했습니다: '+e.message;});
}
function castVote(id:string){ if(mode==='offline') match!.vote(myId,id); else net?.send({t:'vote',map:id}); }
let voteHtml='';
function voteUi(){
  const box=$('vote'), show=mode!=='none'&&(phase==='vote'||phase==='load'||(mode==='online'&&phase!=='waiting'&&loadedMap!==mapNow));
  if(box.hidden===show){box.hidden=!show; if(show&&document.pointerLockElement) document.exitPointerLock(); }
  if(!show){voteHtml='';return;}
  const total=weights.reduce((a,b)=>a+b,0), mine=votes[myId];
  const html=phase==='vote'
    ? `<h2>맵 투표 · ${Math.ceil(Math.max(0,timer))}초</h2><small>표를 받을수록 뽑힐 확률이 올라갑니다</small><div class="cards">`+MAP_IDS.map((id,i)=>{
        const n=Object.values(votes).filter(v=>v===id).length;
        return `<button data-map="${id}" class="${mine===id?'on':''}"><b>${MAP_NAMES[id][0]}</b><span>${MAP_NAMES[id][1]}</span><em>${Math.round(weights[i]/total*100)}%</em><span>${n}표</span><i style="width:${weights[i]/total*100}%"></i></button>`;}).join('')+'</div>'
    : `<h2>${MAP_NAMES[mapNow][0]}</h2><small>불러오는 중…</small>`;
  if(html!==voteHtml) box.innerHTML=voteHtml=html;
}
let mapNow='depot';
$('vote').addEventListener('click',e=>{const b=(e.target as HTMLElement).closest('[data-map]') as HTMLElement|null; if(b) castVote(b.dataset.map!);});

/* ---------- shop and loadout ---------- */
let acct:Account|null=null, tab=0, gearMode:'online'|'practice'='practice';
let practice=cleanLoadout((()=>{try{return JSON.parse(store.get('loadout','null'))}catch{return null}})()??DEFAULT_LOADOUT);
function shopUi(msg=''){
  const net_=gearMode==='online'&&acct, lo=net_?acct!.loadout:practice;
  const stat=(n:number)=>`<i style="width:${Math.min(100,n)}%"></i>`;
  $('shop').innerHTML=`<header><h2>무기고</h2><nav><button data-gear="practice" class="${gearMode==='practice'?'on':''}">오프라인 장비</button><button data-gear="online" class="${gearMode==='online'?'on':''}" ${acct?'':'disabled'}>온라인 장비</button></nav>
    <b>${net_?`${acct!.credits.toLocaleString()} 크레딧`:'연습: 모든 무기 사용 가능'}</b><button data-close>닫기</button></header>
    <small>${net_?`온라인에서 사람 상대에게 매치를 이기면 ${WIN_CREDITS} 크레딧`:'크레딧 구매는 온라인 장비에만 적용됩니다'} <u>${msg}</u></small>
    <nav>${SLOT_NAMES.map((n,i)=>`<button data-tab="${i}" class="${tab===i?'on':''}">${n}</button>`).join('')}</nav>
    <div class="cards">${LIST.filter(w=>w.slot===tab).map(w=>{const own=!net_||!w.price||acct!.owned.includes(w.id), on=lo[tab]===w.id;
      const dmg=w.kind==='shotgun'?w.dmg*9:w.dmg;
      return `<div class="${on?'on':''}"><b>${w.name}</b><span>피해 ${dmg||'-'}${w.mag?` · 장탄 ${w.mag}`:''}</span><span>위력</span>${stat(dmg/1.4)}<span>연사</span>${stat(6/w.rate)}<span>기동</span>${stat((w.speed-0.7)*220)}
        <button data-id="${w.id}" ${on?'disabled':''}>${on?'장착 중':own?'장착':`${w.price.toLocaleString()} 크레딧 구매`}</button></div>`;}).join('')}
      ${tab===4?`<div class="${lo[4]?'':'on'}"><b>없음</b><button data-id="" ${lo[4]?'':'disabled'}>${lo[4]?'해제':'선택됨'}</button></div>`:''}</div>`;
}
async function refreshAccount(){ try{acct=await account(sel('name').value); $('credits').textContent=`${acct.credits.toLocaleString()} 크레딧`;}catch{acct=null;$('credits').textContent='';} }
$('shop').addEventListener('click',async e=>{
  const b=(e.target as HTMLElement).closest('button') as HTMLButtonElement|null; if(!b) return; const d=b.dataset;
  if('close' in d){$('shop').hidden=true;return;}
  if(d.gear){gearMode=d.gear as typeof gearMode; return shopUi();}
  if(d.tab){tab=Number(d.tab); return shopUi();}
  if(d.id===undefined) return;
  if(gearMode==='practice'){ practice[tab]=d.id; practice=cleanLoadout(practice); store.set('loadout',JSON.stringify(practice)); return shopUi(); }
  try{
    const name=sel('name').value, owned=!d.id||!WEAPONS[d.id].price||acct!.owned.includes(d.id);
    if(owned){const lo=[...acct!.loadout]; lo[tab]=d.id; acct=await account(name,'/api/equip',{loadout:lo});}
    else acct=await account(name,'/api/buy',{id:d.id});
    $('credits').textContent=`${acct.credits.toLocaleString()} 크레딧`; shopUi();
  }catch(err){shopUi((err as Error).message);}
});
$('armory').onclick=async()=>{ $('shop').hidden=false; shopUi(); await refreshAccount(); if(!$('shop').hidden){ if(!acct) gearMode='practice'; shopUi(); } };

/* ---------- sessions ---------- */
function resetSession(){
  avatars.forEach(a=>renderer.dynamicRoot.remove(a.root)); avatars.clear(); pending=[];unsent=[];snaps=[];feed.length=0;banner.t=0;needSync=true;seq=0;views=[];
  projMeshes.forEach(m=>renderer.dynamicRoot.remove(m)); projMeshes.clear(); projectiles=[];smokes=[];votes={};slot=0;phase='waiting';
}
function startOffline(size:number,diff:Difficulty){
  resetSession(); mode='offline'; match=new Match(size); const board=newBoard(); bots=[];
  myId=match.add(sel('name').value,false,0,practice)!.id;
  for(let i=1;i<size*2;i++){
    const team=i<size?0:1; const p=match.add(team===0?'아군 봇':`적 봇 ${i-size+1}`,true,team,botLoadout(team===0?'normal':diff))!;
    bots.push(new Bot(p.id,team===0?'normal':diff,STYLES[(i+Math.floor(Math.random()*3))%3],board));
  }
  play();
}
async function startOnline(how:{quick:number}|{create:number}|{join:string}){
  resetSession(); $('status').textContent='서버에 연결 중…';
  net=new Net(); net.onStatus=s=>{$('net').textContent=s}; net.onFail=s=>{toMenu();$('status').textContent=s};
  net.onWelcome=()=>{myId=net!.id;pending=[];needSync=true;};
  net.onSnap=onSnap; net.onReward=(got,total)=>{banner={text:`매치 승리  +${got} 크레딧 (보유 ${total.toLocaleString()})`,t:9};};
  try{await net.start(sel('name').value,how); mode='online'; $('status').textContent=''; play();}
  catch(e){$('status').textContent=String((e as Error).message);}
}
function onSnap(s:Snap){
  snaps.push(s); if(snaps.length>60) snaps.shift();
  const now=performance.now()/1000; const off=s.time-now; clockOff=snaps.length<3||Math.abs(off-clockOff)>0.5?off:clockOff+(off-clockOff)*0.05;
  phase=s.phase;timer=s.timer;score=s.score;votes=s.votes;weights=s.w;mapNow=s.map;projectiles=s.pr;smokes=s.sm;
  if(phase!=='vote'&&phase!=='waiting') ensureMap(s.map);
  views=s.p.map(p=>({id:p.i,team:p.tm,name:p.n,x:p.x,y:p.y,z:p.z,yaw:p.yw,pitch:p.pt,hp:p.hp,alive:p.al,lo:p.lo,mag:p.mg,res:p.rs,slot:p.s,blind:p.bl,reload:p.rl,kills:p.k,deaths:p.d,damage:p.dm,bot:p.b,connected:p.c}));
  const me=s.p.find(p=>p.i===myId);
  if(me){
    // reconciliation: rewind to the server state and replay inputs it has not seen yet
    const before=new THREE.Vector3(local.x,local.y,local.z);
    Object.assign(local,{x:me.x,y:me.y,z:me.z,vx:me.vx,vy:me.vy,vz:me.vz,ground:me.g});
    pending=pending.filter(c=>c.seq>me.ack);
    if(me.al&&s.phase!=='freeze'&&loadedMap===s.map) for(const c of pending) move(local,c,getMap(s.map),WEAPONS[me.lo[c.s]]?.speed??1);
    const err=before.sub(new THREE.Vector3(local.x,local.y,local.z));
    if(needSync||err.length()>1.5){smooth.set(0,0,0); if(needSync){yaw=me.yw;pitch=me.pt;needSync=false;} prevPos=[local.x,local.y,local.z];}
    else {smooth.add(err); prevPos=[prevPos[0]-err.x,prevPos[1]-err.y,prevPos[2]-err.z]; debug.errorSum+=err.length();}
  }
  s.ev.forEach(onEvent);
}
function play(){ $('menu').hidden=true; $('hud').hidden=false; audio.start(); lock(); }
// embedded frames may refuse pointer lock: fall back to steering with the mouse over the canvas (Esc opens the menu)
let freeLook=false;
const active=()=>isTouch?$('pause').hidden:document.pointerLockElement===canvas||(freeLook&&$('pause').hidden);
function noLock(){ freeLook=true; $('pause').hidden=true; $('net').textContent='마우스 잠금 불가: 화면 위 마우스 이동으로 시점, Esc 로 메뉴'; }
function fullscreen(){ const el=document.documentElement as any; if(document.fullscreenElement||!el.requestFullscreen) return;
  el.requestFullscreen().then(()=>(screen.orientation as any)?.lock?.('landscape')).catch(()=>{}); }
function lock(){ $('pause').hidden=true; if(isTouch){fullscreen();return;} try{ const p:any=canvas.requestPointerLock?.(); p?.catch?.(noLock); }catch{noLock();} }
document.addEventListener('pointerlockerror',noLock);
addEventListener('keydown',e=>{if(e.code==='Escape'&&freeLook&&mode!=='none')$('pause').hidden=!$('pause').hidden;});
function toMenu(){ net?.leave(); net=null; match=null; mode='none'; $('vote').hidden=true; refreshAccount(); document.exitPointerLock?.(); $('menu').hidden=false; $('board').hidden=true; touch?.show(false,false); $('hud').hidden=true; $('pause').hidden=true; $('net').textContent=''; checkOnline(); }

/* ---------- input ---------- */
const KEY:Record<string,number>={KeyW:B_FWD,KeyS:B_BACK,KeyA:B_LEFT,KeyD:B_RIGHT,Space:B_JUMP,KeyR:B_RELOAD,ShiftLeft:B_WALK};
addEventListener('keydown',e=>{if(mode==='none')return; if(e.code==='Tab'){e.preventDefault();$('board').hidden=false;} if(e.code==='Space')e.preventDefault(); buttons|=KEY[e.code]??0;
  if(e.code==='KeyF'&&mode==='online') net!.send({t:'fill'});
  const n=['Digit1','Digit2','Digit3','Digit4','Digit5'].indexOf(e.code); if(n>=0) pick(n); if(e.code==='KeyQ') pick(lastSlot); });
function pick(n:number){ const me=views.find(v=>v.id===myId); if(!me||n===slot||!me.lo[n]) return; lastSlot=slot; slot=n; swapT=0.4; }
addEventListener('wheel',e=>{ const me=views.find(v=>v.id===myId); if(!me||mode==='none'||!$('vote').hidden) return; const d=Math.sign(e.deltaY); for(let i=1;i<5;i++){const n=(slot+d*i+10)%5; if(me.lo[n]){pick(n);break;}} },{passive:true});
// developer tools cannot truly be blocked by a page; this only removes the easy shortcuts. Scores, credits and damage are decided by the server.
addEventListener('keydown',e=>{ const k=e.code; if(k==='F12'||((e.ctrlKey||e.metaKey)&&(e.shiftKey||e.altKey)&&(k==='KeyI'||k==='KeyJ'||k==='KeyC'||k==='KeyK'))||((e.ctrlKey||e.metaKey)&&k==='KeyU')){e.preventDefault();e.stopImmediatePropagation();} },{capture:true});
addEventListener('keyup',e=>{if(e.code==='Tab')$('board').hidden=true; buttons&=~(KEY[e.code]??0);});
addEventListener('blur',()=>{buttons=0;mouseFire=mouseAds=false;});
addEventListener('mousemove',e=>{if(isTouch||!active()||(freeLook&&e.target!==canvas))return; const s=0.0022*Number(sel('sens').value)*renderer.camera.fov/78;
  yaw-=e.movementX*s; pitch=Math.max(-1.54,Math.min(1.54,pitch-e.movementY*s)); sway[0]+=e.movementX*0.00012; sway[1]+=e.movementY*0.00012;});
canvas.addEventListener('mousedown',e=>{if(isTouch||mode==='none')return; if(!active()){lock();return;} if(e.button===0)mouseFire=true; if(e.button===2)mouseAds=true;});
addEventListener('mouseup',e=>{if(e.button===0)mouseFire=false; if(e.button===2)mouseAds=false;});
addEventListener('contextmenu',e=>e.preventDefault());
document.addEventListener('pointerlockchange',()=>{if(document.pointerLockElement===canvas)freeLook=false; $('pause').hidden=document.pointerLockElement===canvas||mode==='none'; if($('pause').hidden===false){buttons=0;mouseFire=mouseAds=false;}});
const touch=isTouch?createTouch({
  look:(dx,dy)=>{ if(!active()) return; const s=0.0052*Number(sel('sens').value)*renderer.camera.fov/78;
    yaw-=dx*s; pitch=Math.max(-1.54,Math.min(1.54,pitch-dy*s)); sway[0]+=dx*0.00012; sway[1]+=dy*0.00012; },
  pick, pause:()=>{$('board').hidden=true;$('pause').hidden=false;}, fill:()=>net?.send({t:'fill'}),
  board:()=>{$('board').hidden=!$('board').hidden;}, holdAds:()=>views.find(v=>v.id===myId)?.lo[slot]==='c4', resume:()=>audio.start(),
}):null;
// switching apps must not leave the player running around or the bots shooting
document.addEventListener('visibilitychange',()=>{ if(isTouch&&document.hidden&&mode!=='none'){touch?.reset();$('pause').hidden=false;} });
$('resume').onclick=lock; $('quit').onclick=toMenu;
$('offline').onclick=()=>startOffline(Number(sel('mode').value),sel('difficulty').value as Difficulty);
$('quick').onclick=()=>startOnline({quick:Number(sel('mode').value)});
$('create').onclick=()=>startOnline({create:Number(sel('mode').value)});
$('join').onclick=()=>startOnline({join:sel('code').value.trim().toUpperCase()});

async function checkOnline(){
  const ok=await online();
  for(const id of ['quick','create','join']) ($(id) as HTMLButtonElement).disabled=!ok;
  if(ok) refreshAccount();
  $('server').textContent=ok?'온라인 서버 연결됨':'온라인 서버에 연결할 수 없습니다. 오프라인 봇전은 가능합니다.';
}
addEventListener('online',checkOnline); addEventListener('offline',checkOnline);

/* ---------- fixed-step simulation ---------- */
function predictFire(b:number,me:View|undefined){
  // immediate feedback; the authority decides what actually happens
  const held=!!(b&B_FIRE), pressed=held&&!trigger; trigger=held; localCool=Math.max(0,localCool-DT); swapT=Math.max(0,swapT-DT);
  if(!me||!me.alive||phase!=='live'||swapT>0||me.reload||localCool>1e-6) return;
  const id=me.lo[slot], w=WEAPONS[id]; if(!w||!(w.auto?held:pressed)) return;
  if(w.kind!=='melee'&&me.mag[slot]<=0) return;
  localCool=w.rate;
  if(w.kind==='melee'){swingT=1;audio.swing(null);}
  else if(w.kind==='gun'||w.kind==='shotgun') muzzleFlash(id);
  else if(w.kind==='rocket'){muzzleFlash(id);for(let i=0;i<8;i++){const d=dirFrom(yaw,pitch);puffs.add(new THREE.Vector3(local.x-d[0],local.y+1.5-d[1],local.z-d[2]),[0.5,0.48,0.45],1.2,0.3,1.8,0.6,new THREE.Vector3(-d[0]*4+Math.random()-0.5,-d[1]*4+Math.random(),-d[2]*4+Math.random()-0.5));}}
  else {throwT=1;audio.toss(null);}
}
function step(){
  let b=buttons|(touch?.read()??0); if(mouseFire)b|=B_FIRE; if(mouseAds)b|=B_ADS;
  if((!active()&&!debug.autopilot)||!$('vote').hidden) b=0;
  const me=views.find(v=>v.id===myId);
  const cmd:Cmd={seq:++seq,b,yaw,pitch,s:slot};
  prevPos=[local.x,local.y,local.z];
  const wasReload=me?.reload??0;
  if(match){
    const p=match.players.find(q=>q.id===myId)!;
    cmd.view=match.time; predictFire(b,me);
    match.apply(p,cmd);
    for(const bt of bots){ if(match.phase==='vote'&&!match.votes.has(bt.id)&&Math.random()<0.012) match.vote(bt.id,MAP_IDS[Math.floor(Math.random()*MAP_IDS.length)]); match.apply(match.players.find(q=>q.id===bt.id)!,bt.think(match)); }
    match.tick(DT);
    Object.assign(local,{x:p.x,y:p.y,z:p.z,vx:p.vx,vy:p.vy,vz:p.vz,ground:p.ground});
    phase=match.phase;timer=match.timer;score=match.score;votes=Object.fromEntries(match.votes);weights=match.weights();mapNow=match.map.id;
    projectiles=match.projectiles.map(q=>({id:q.id,k:q.kind,p:q.p,v:q.v,st:q.stuck}));smokes=match.smokes;
    if(phase!=='vote') ensureMap(mapNow);
    views=match.players.map(q=>({id:q.id,team:q.team,name:q.name,x:q.x,y:q.y,z:q.z,yaw:q.yaw,pitch:q.pitch,hp:q.hp,alive:q.alive,lo:q.lo,mag:q.mag,res:q.res,slot:q.slot,blind:q.blind,reload:q.reload,kills:q.kills,deaths:q.deaths,damage:q.damage,bot:q.bot,connected:true}));
    const ev=match.events; match.events=[];
    ev.forEach(e=>{onEvent(e); if(e.t==='start'){const n=match!.players.find(q=>q.id===myId)!;yaw=n.yaw;pitch=0;Object.assign(local,{x:n.x,y:n.y,z:n.z});prevPos=[n.x,n.y,n.z];}});
  } else if(net&&me){
    cmd.view=performance.now()/1000+clockOff-0.1;
    predictFire(b,me);
    if(me.alive&&phase!=='freeze'&&loadedMap===mapNow&&phase!=='vote'&&phase!=='load') move(local,cmd,renderer.map,WEAPONS[me.lo[slot]]?.speed??1);
    pending.push(cmd); unsent.push(cmd); if(pending.length>120) pending.shift();
    if(unsent.length>=2){net.send({t:'cmds',c:unsent});unsent=[];}
  }
  const now=views.find(v=>v.id===myId); if(now&&now.reload>0&&!wasReload) audio.reload();
  const moved=Math.hypot(local.x-prevPos[0],local.z-prevPos[2]);
  if(local.ground&&moved<0.2){stepDist+=moved; if(stepDist>0.9&&Math.floor(stepDist*10)%9===0) ripple(local.x,local.z,local.y,0.8);
    if(stepDist>2.1){stepDist=0; ripple(local.x,local.z,local.y); if(!(b&(B_WALK|B_ADS))) audio.step(null,local.x,local.y,local.z);}}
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
function pose(a:Avatar,v:View,x:number,y:number,z:number,d:number,dt:number){
  a.phase+=d<1?d*3.2:0; const amp=Math.min(1,d/dt/4);
  a.root.position.set(x,y,z); a.root.rotation.y=v.yaw;
  a.fall=v.alive?0:Math.min(1,a.fall+dt*2.6);
  a.root.rotation.x=a.fall*a.fall*1.5; a.root.position.y+=a.fall*0.16;
  a.legs.forEach((l,i)=>{const s=Math.sin(a.phase+i*Math.PI);l.rotation.x=s*0.65*amp;a.knees[i].rotation.x=-Math.max(0,Math.cos(a.phase+i*Math.PI))*0.9*amp;});
  a.torso.position.y=0.92+Math.abs(Math.cos(a.phase))*0.03*amp; a.torso.rotation.x=v.pitch*0.5;
}
function updateAvatars(dt:number){
  for(const [id,a] of avatars) if(!views.some(v=>v.id===id)){renderer.dynamicRoot.remove(a.root);avatars.delete(id);}
  const casters:{x:number;y:number;z:number;d:number}[]=[];
  for(const raw of views){
    if(raw.id===myId){
      // own body: never drawn by the main camera (layer 1), but it casts a shadow and shows in the water
      if(!me3||me3.team!==raw.team){ if(me3) renderer.dynamicRoot.remove(me3.root); me3={...avatar(renderer,raw.team),team:raw.team}; renderer.dynamicRoot.add(me3.root); me3.root.traverse(o=>o.layers.set(1)); }
      setWeapon(renderer,me3,raw.lo[raw.slot]||'knife',1);
      const d=Math.hypot(local.x-me3.root.position.x,local.z-me3.root.position.z);
      pose(me3,{...raw,yaw,pitch},local.x,local.y,local.z,d,dt);
      if(raw.alive) casters.push({x:local.x,y:local.y,z:local.z,d:0});
      continue;
    }
    const v=remoteState(raw);
    let a=avatars.get(v.id);
    if(!a||a.team!==v.team){ if(a)renderer.dynamicRoot.remove(a.root); a={...avatar(renderer,v.team),team:v.team,step:0,last:[v.x,v.y,v.z] as V3}; avatars.set(v.id,a); renderer.dynamicRoot.add(a.root); }
    setWeapon(renderer,a,v.lo[v.slot]||'knife');
    const d=Math.hypot(v.x-a.last[0],v.z-a.last[2]); a.last=[v.x,v.y,v.z];
    pose(a,v,v.x,v.y,v.z,d,dt);
    if(v.alive) casters.push({x:v.x,y:v.y,z:v.z,d:Math.hypot(v.x-local.x,v.z-local.z)});
    if(d<1&&v.alive){a.step+=d; if(a.step>1.4){a.step=0; ripple(v.x,v.z,v.y); if(d/dt>3) audio.step([v.x,v.y,v.z],v.x,v.y,v.z);}}
  }
  casters.sort((a,b)=>a.d-b.d);
  renderer.casters.forEach((c,i)=>{const q=casters[i]; if(q) c.set(q.x,q.y,q.z,1); else c.w=0;});
}
function updateProjectiles(dt:number){
  for(const [id,m] of projMeshes) if(!projectiles.some(q=>q.id===id)){renderer.dynamicRoot.remove(m);projMeshes.delete(id);}
  smokeT-=dt; const emit=smokeT<=0; if(emit) smokeT=0.05;
  for(const q of projectiles){
    let m=projMeshes.get(q.id);
    if(!m){ m=weaponModel(renderer,q.k==='rocket'?'rpg':q.k,false).group; projMeshes.set(q.id,m); renderer.dynamicRoot.add(m); m.position.set(...q.p); }
    m.position.lerp(new THREE.Vector3(...q.p),mode==='online'?Math.min(1,dt*25):1);
    if(q.k==='rocket'){ m.lookAt(m.position.x-q.v[0],m.position.y-q.v[1],m.position.z-q.v[2]); if(emit) puffs.add(m.position,[0.55,0.53,0.5],0.9,0.15,0.9,0.55); puffs.add(m.position,[12,5,1],0.07,0.3,0.15,1,new THREE.Vector3(),true); }
    else if(!q.st){ m.rotation.x+=dt*9; m.rotation.z+=dt*5; }
  }
  if(emit) for(const s of smokes) for(let i=0;i<2;i++) if(s.t>2) puffs.add(new THREE.Vector3(s.p[0]+(Math.random()-0.5)*3.2,s.p[1]+(Math.random()-0.6)*1.6,s.p[2]+(Math.random()-0.5)*3.2),[0.62,0.63,0.65],2.2,1.2,2.6,0.7,new THREE.Vector3((Math.random()-0.5)*0.3,0.1,(Math.random()-0.5)*0.3));
  puffs.update(dt);
}

/* ---------- HUD ---------- */
let hudT=0, slotsHtml='';
const esc=(s:string)=>s.replace(/[&<>"]/g,c=>`&#${c.charCodeAt(0)};`);
function hud(dt:number){
  hitT-=dt; $('hit').style.opacity=hitT>0?'1':'0'; banner.t-=dt; feed.forEach(f=>f.t-=dt); while(feed.length&&feed[0].t<=0) feed.shift();
  hudT-=dt; if(hudT>0) return; hudT=0.1;
  const me=views.find(v=>v.id===myId); if(!me) return;
  const w=WEAPONS[me.lo[me.slot]]??WEAPONS.knife;
  $('hp').textContent=String(me.hp); $('ammo').textContent=me.reload?'재장전':w.mag?`${me.mag[me.slot]} / ${me.res[me.slot]}`:'';
  const slotsNext=me.lo.map((id,i)=>id?`<div data-slot="${i}" class="${i===slot?'on':''}${w.mag!==undefined&&WEAPONS[id].mag&&!(me.mag[i]+me.res[i])?' empty':''}">${i+1} ${WEAPONS[id].name}</div>`:'').join('')+(w.kind==='c4'?`<small>${isTouch?'사격 설치 · 조준 폭파':'좌클릭 설치 · 우클릭 폭파'}</small>`:'');
  if(slotsNext!==slotsHtml) $('slots').innerHTML=slotsHtml=slotsNext;
  $('score').textContent=`${score[me.team]}  :  ${score[1-me.team]}`;
  $('timer').textContent=phase==='live'?`${Math.floor(Math.max(0,timer)/60)}:${String(Math.floor(Math.max(0,timer)%60)).padStart(2,'0')}`:phase==='freeze'?`시작 ${Math.ceil(timer)}`:phase==='waiting'?'대기 중':'';
  $('banner').textContent=banner.t>0?banner.text:!me.alive&&phase==='live'?'사망 (다음 라운드에 부활)':'';
  $('feed').innerHTML=feed.map(f=>`<div>${esc(f.text)}</div>`).join('');
  $('room').textContent=net&&mode==='online'?`방 ${net.code} · ${views.length}/${net.size*2}명 · ${Math.round(net.ping)} ms${phase==='waiting'?(isTouch?'':' · F 키: 빈자리를 봇으로 채우기'):''}`:'오프라인';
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
    const dead=me&&!me.alive; const aiming=me?WEAPONS[me.lo[slot]]:undefined;
    cam.position.set(ex,ey+(dead?0.35:EYE),ez); shake*=Math.exp(-dt*9);
    cam.rotation.set(pitch,yaw,dead?0.35:(Math.random()-0.5)*shake);
    adsK+=(((mouseAds||touch?.aiming)&&!dead&&aiming&&(aiming.kind==='gun'||aiming.kind==='shotgun'||aiming.kind==='rocket')&&!me?.reload&&swapT<=0?1:0)-adsK)*Math.min(1,dt*14);
    const zoom=aiming?.zoom??1.45, fov=2*Math.atan(Math.tan(39*Math.PI/180)/(1+(zoom-1)*adsK))*180/Math.PI; if(Math.abs(cam.fov-fov)>0.01){cam.fov=fov;cam.updateProjectionMatrix();}
    const speed=Math.hypot(local.vx,local.vz); bob+=speed*dt*1.7; recoil*=Math.exp(-dt*11); sway[0]*=Math.exp(-dt*9); sway[1]*=Math.exp(-dt*9);
    const id=me?.lo[slot]||'k2', w=WEAPONS[id]; setView(id);
    throwT=Math.max(0,throwT-dt*3.2); swingT=Math.max(0,swingT-dt*3.6);
    const rl=me?.reload?Math.sin(Math.PI*Math.min(1,Math.max(0,1-me.reload/w.reload))):0, bk=Math.min(1,speed/5)*(1-adsK*0.9), dip=Math.sin(Math.min(1,swapT/0.4)*Math.PI*0.5);
    const hip:V3=id==='rpg'?[0.22,-0.17,-0.6]:w.slot===2?[0.2,-0.2,-0.42]:w.slot===3||w.slot===4?[0.18,-0.17,-0.4]:w.slot===1?[0.13,-0.14,-0.42]:[0.16,-0.15,-0.34], aim:V3=[0,-vm.sight,w.slot===1?-0.4:-0.26];
    vm.root.visible=!dead&&!(w.scope&&adsK>0.85);
    const sw=Math.sin((1-swingT)*Math.PI)*(swingT>0?1:0), th=Math.sin((1-throwT)*Math.PI)*(throwT>0?1:0), hk=1-adsK;
    vm.root.position.set(hip[0]*hk+aim[0]*adsK+(-sway[0]+Math.sin(bob)*0.006*bk)-sw*0.26, hip[1]*hk+aim[1]*adsK+sway[1]-Math.abs(Math.cos(bob))*0.008*bk-rl*0.12-dip*0.25+th*0.08, hip[2]*hk+aim[2]*adsK+recoil*0.045-sw*0.18-th*0.22);
    vm.root.rotation.set(recoil*0.06*w.kick-rl*0.5-dip*0.7-th*0.9+(w.slot===2?0.35-sw*1.1:0), hk*0.04+sway[0]*0.6+(w.slot===2?0.3+sw*0.9:0), rl*0.6+(w.slot===2?-0.3-sw*0.6:0));
    audio.listener([cam.position.x,cam.position.y,cam.position.z],yaw);
    $('cross').style.opacity=adsK>0.5||dead||aiming?.scope?'0':'1';
    $('scope').hidden=!(aiming?.scope&&adsK>0.85&&!dead);
    flashK*=Math.exp(-dt*(flashK>0.8?0.35:1.4)); $('blind').style.opacity=String(Math.min(1,flashK));
    updateProjectiles(dt); voteUi(); touch?.show(!!$('pause').hidden&&!!$('vote').hidden,mode==='online'&&phase==='waiting');
    teamTags(); hud(dt);
  } else {
    const t=now/1000*0.05; cam.position.set(Math.sin(t)*9-6,2.3,7+Math.cos(t)*1.5); cam.lookAt(2,1.4,-2); vm.root.visible=false; puffs.update(dt); $('scope').hidden=true; $('blind').style.opacity='0'; if(me3){renderer.dynamicRoot.remove(me3.root);me3=null;} renderer.casters.forEach(c=>c.w=0);
  }
  if(debug.pose){cam.position.set(...debug.pose.p);cam.rotation.set(debug.pose.pitch,debug.pose.yaw,0);vm.root.visible=true;if(vmId==='rpg') vm.root.position.set(0.22,-0.17,-0.6); else vm.root.position.set(0.16,-0.15,-0.34); vm.root.rotation.set(0,0.04,0);}
  cam.updateMatrixWorld();
  renderer.viewRoot.position.copy(cam.position); renderer.viewRoot.quaternion.copy(cam.quaternion); renderer.viewRoot.updateMatrixWorld(true);
  // view model is lit at its true world position; muzzle flash and particles
  flashT-=dt; muzzle.visible=flashT>0&&vm.root.visible;
  if(flashT>0){muzzle.rotation.z=Math.random()*6; const m=vm.weapon.localToWorld(vm.muzzle.clone()); renderer.flash.set(m.x,m.y,m.z,9);} else renderer.flash.w=0;
  for(let i=fx.length-1;i>=0;i--){const f=fx[i];f.t+=dt; if(f.v){f.v.y-=9*dt;f.o.position.addScaledVector(f.v,dt);} if(f.t>f.life){renderer.dynamicRoot.remove(f.o);fx.splice(i,1);}}
  renderer.damage*=Math.exp(-dt*3);
  renderer.render(dt);
}

function setView(id:string){
  if(vmId===id) return; const next=viewModel(renderer,id);
  renderer.viewRoot.clear(); renderer.viewRoot.add(next.root); next.weapon.add(muzzle); muzzle.position.copy(next.muzzle); vm=next; vmId=id;
  renderer.viewRoot.traverse(o=>o.frustumCulled=false);
}
async function boot(){
  const q=sel('quality').value as Quality;
  try{renderer=new Renderer(canvas,q);}catch{$('status').textContent='WebGL 2를 사용할 수 없는 브라우저입니다.';return;}
  if(!renderer.gl.capabilities.isWebGL2){$('status').textContent='WebGL 2가 필요합니다.';return;}
  checkOnline();
  await renderer.load((f,msg)=>$('status').textContent=`${msg} 불러오는 중 ${Math.round(f*100)}%`);
  $('status').textContent='맵 불러오는 중…'; await renderer.loadMap('depot'); loadedMap='depot'; audio.map=renderer.map;
  $('status').textContent='';
  puffs=new Puffs(renderer.dynamicRoot);
  decalMat=renderer.material(null,{color:0x0b0a09,rough:0.9});
  tracerM=glow(9,5,1.6); sparkM=glow(7,3,0.6); muzzleM=glow(30,15,4);
  const star=new THREE.Shape(); for(let i=0;i<10;i++){const a=i/10*Math.PI*2,r=i%2?0.018:0.07; star[i?'lineTo':'moveTo'](Math.cos(a)*r,Math.sin(a)*r);}
  muzzle=new THREE.Mesh(new THREE.ShapeGeometry(star),muzzleM); (muzzleM as THREE.ShaderMaterial).side=THREE.DoubleSide;
  setView('k2');
  renderer.resize(); addEventListener('resize',()=>renderer.resize());
  sel('quality').addEventListener('change',()=>location.reload());
  ($('offline') as HTMLButtonElement).disabled=false;
  // test hooks exist only in test builds; shipped builds expose nothing to the console
  if((import.meta as any).env.VITE_TEST) (window as any).__game={give:(n:number)=>pick(n),vote:castVote,loaded:()=>loadedMap,view:(id:string)=>setView(id),shoot:(map:string)=>renderer.loadMap(map).then(()=>{loadedMap=map}),debug,renderer,state:()=>({mode,phase,timer,score,views,myId,map:mapNow,slot,votes,local:{...local},ping:net?.ping,code:net?.code}),
    match:()=>match,drop:()=>net?.ws.close(),raw:(m:unknown)=>net?.send(m),input:(b:number,y?:number,p?:number)=>{buttons=b;if(y!==undefined)yaw=y;if(p!==undefined)pitch=p;},fire:(v:boolean)=>{mouseFire=v},startOffline,startOnline};
  requestAnimationFrame(frame);
}
boot().catch(e=>{console.error(e);$('status').textContent='불러오기 실패: '+e.message;});
if('serviceWorker' in navigator && !(import.meta as any).env.DEV) navigator.serviceWorker.register('./sw.js').catch(()=>{});

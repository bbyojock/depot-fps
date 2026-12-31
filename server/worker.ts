import { Match } from '../shared/sim.ts';
import type { Cmd, Player, Ev } from '../shared/sim.ts';
import { Bot, newBoard, STYLES, botLoadout } from '../shared/bots.ts';
import { MAP_IDS } from '../shared/map.ts';
import { WEAPONS, FREE, DEFAULT_LOADOUT, cleanLoadout, START_CREDITS, WIN_CREDITS } from '../shared/weapons.ts';

interface Env { ROOMS:DurableObjectNamespace; LOBBY:DurableObjectNamespace; SECRET?:string; ASSETS?:Fetcher; }
const enc=new TextEncoder();
async function hmac(secret:string,data:string){
  const k=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC',k,enc.encode(data))))).replace(/[+/=]/g,c=>c==='+'?'-':c==='/'?'_':'');
}
async function sign(env:Env,payload:object){const b=btoa(encodeURIComponent(JSON.stringify(payload)));return b+'.'+await hmac(env.SECRET!,b);}
async function verify(env:Env,token:string|null,anyAge=false):Promise<any>{
  const [b,s]=(token??'').split('.'); if(!b||!s) return null;
  const want=await hmac(env.SECRET!,b); if(want.length!==s.length) return null;
  let diff=0; for(let i=0;i<s.length;i++) diff|=s.charCodeAt(i)^want.charCodeAt(i);
  if(diff) return null; const p=JSON.parse(decodeURIComponent(atob(b))); return anyAge||p.exp>Date.now()?p:null;
}
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'content-type','access-control-allow-methods':'GET,POST,OPTIONS'};
const json=(o:unknown,status=200)=>new Response(JSON.stringify(o),{status,headers:{'content-type':'application/json',...cors}});

export default {
  async fetch(req:Request,env:Env):Promise<Response>{
    const url=new URL(req.url);
    if(!url.pathname.startsWith('/api/')) return env.ASSETS?env.ASSETS.fetch(req):new Response('not found',{status:404});
    if(req.method==='OPTIONS') return new Response(null,{headers:cors});
    if(!env.SECRET) return json({error:'SECRET is not configured'},500);
    const lobby=env.LOBBY.get(env.LOBBY.idFromName('global'));
    if(url.pathname==='/api/health') return json({ok:true});
    const room=url.pathname.match(/^\/api\/room\/([A-Z0-9]{5})$/);
    if(room){
      const user=await verify(env,url.searchParams.get('token')); if(!user) return json({error:'unauthorized'},401);
      if(req.headers.get('upgrade')!=='websocket') return json({error:'websocket required'},426);
      const fwd=new URL(req.url); fwd.searchParams.set('name',user.name); fwd.searchParams.set('uid',user.uid);
      return env.ROOMS.get(env.ROOMS.idFromName(room[1])).fetch(new Request(fwd,req));
    }
    if(['/api/account','/api/buy','/api/equip'].includes(url.pathname)&&req.method==='POST'){
      const body:any=await req.json().catch(()=>({}));
      const name=String(body.name??'').replace(/[^\p{L}\p{N} _-]/gu,'').slice(0,16).trim()||'Player';
      // a validly signed token keeps its account; anything else starts a new one
      const uid=(await verify(env,body.token??null,true))?.uid??crypto.randomUUID();
      const res=await lobby.fetch(new Request('https://lobby/internal'+url.pathname.slice(4),{method:'POST',body:JSON.stringify({uid,id:body.id,loadout:body.loadout})}));
      const data:any=await res.json(); if(!res.ok) return json(data,res.status);
      return json({...data,name,token:await sign(env,{name,uid,exp:Date.now()+365*86400e3})});
    }
    if(url.pathname.startsWith('/api/internal')) return json({error:'not found'},404);
    return lobby.fetch(req);
  }
};

/** Matchmaking, room codes and persistent results (Durable Object SQLite storage). */
export class Lobby {
  state:DurableObjectState;
  constructor(state:DurableObjectState){this.state=state;}
  async fetch(req:Request){
    const path=new URL(req.url).pathname, s=this.state.storage;
    if(path==='/api/leaderboard') return json([...(await s.list({prefix:'result:',limit:20,reverse:true})).values()]);
    const body:any=await req.json().catch(()=>({}));
    // accounts: one Durable Object handles these in order, so a purchase cannot be spent twice
    if(['/internal/account','/internal/buy','/internal/equip','/internal/reward'].includes(path)){
      const key='acct:'+body.uid, a:any=await s.get(key)??{credits:START_CREDITS,owned:[...FREE],loadout:[...DEFAULT_LOADOUT]};
      if(path==='/internal/buy'){
        const w=Object.hasOwn(WEAPONS,body.id)?WEAPONS[body.id]:null;
        if(!w) return json({error:'없는 무기입니다'},400);
        if(!a.owned.includes(w.id)){
          if(a.credits<w.price) return json({error:'크레딧이 부족합니다'},400);
          a.credits-=w.price; a.owned.push(w.id); a.loadout[w.slot]=w.id;
        }
      }
      if(path==='/internal/equip') a.loadout=cleanLoadout(body.loadout,a.owned);
      if(path==='/internal/reward') a.credits+=WIN_CREDITS;
      await s.put(key,a); return json(a);
    }
    if(path==='/internal/status'){
      const r:any=await s.get('room:'+body.code); if(r) await s.put('room:'+body.code,{...r,humans:body.humans,open:body.open,seen:Date.now()});
      return json({ok:true});
    }
    if(path==='/internal/result'){ await s.put('result:'+Date.now().toString().padStart(15,'0'),body); return json({ok:true}); }
    const size=body.size===2?2:1;
    if(path==='/api/quick'){
      const now=Date.now();
      for(const [key,r] of await s.list<any>({prefix:'room:'})){
        if(now-r.seen>6*3600e3){await s.delete(key);continue;}
        const fresh=r.humans>0?now-r.seen<60e3:now-r.created<15e3;
        if(r.quick&&r.size===size&&r.open&&fresh&&r.reserved<size*2){await s.put(key,{...r,reserved:r.reserved+1});return json({code:r.code,size});}
      }
      return json(await this.create(size,true));
    }
    if(path==='/api/create') return json(await this.create(size,false));
    if(path==='/api/join'){
      const r:any=await s.get('room:'+String(body.code).toUpperCase());
      return r?json({code:r.code,size:r.size}):json({error:'없는 방 코드입니다'},404);
    }
    return json({error:'not found'},404);
  }
  private async create(size:number,quick:boolean){
    const A='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const code=[...crypto.getRandomValues(new Uint8Array(5))].map(b=>A[b%A.length]).join('');
    await this.state.storage.put('room:'+code,{code,size,quick,humans:0,open:true,reserved:1,created:Date.now(),seen:Date.now()});
    return {code,size};
  }
}

interface Seat { ws:WebSocket|null; uid:string; key:string; queue:Cmd[]; budget:number; gone:number; msgs:number; rtt:number; bot?:Bot; }
const TICK=1/30;
/** Authoritative match room. Clients only ever send inputs. */
export class Room {
  state:DurableObjectState; env:Env; match:Match|null=null; seats=new Map<number,Seat>(); code=''; loop:any=null; last=0; acc=0; board=newBoard(); ticks=0; played=new Map<string,number>();
  constructor(state:DurableObjectState,env:Env){this.state=state;this.env=env;}
  async fetch(req:Request){
    const url=new URL(req.url); this.code=url.pathname.split('/').pop()!;
    const pair=new WebSocketPair(); const [client,ws]=[pair[0],pair[1]]; ws.accept();
    const reply=()=>new Response(null,{status:101,webSocket:client});
    const fail=(message:string)=>{ws.send(JSON.stringify({t:'error',message}));ws.close(1008,message);return reply();};
    if(!this.match){
      const info=await this.lobby('/api/join',{code:this.code});
      if(info.error) return fail(info.error);
      this.match??=new Match(info.size,crypto.getRandomValues(new Uint32Array(1))[0]);
    }
    const uid=url.searchParams.get('uid')!, rejoin=url.searchParams.get('rejoin');
    let id=-1;
    // reconnection: same session and same seat key
    for(const [k,s] of this.seats) if(s.uid===uid&&rejoin&&s.key===rejoin){id=k;try{s.ws?.close(1000,'replaced')}catch{}}
    if(id<0){
      const botSeat=[...this.seats].find(([,s])=>s.bot);
      if(this.match.full&&botSeat) this.remove(botSeat[0]);
      const acct=await this.lobby('/internal/account',{uid});
      const p=this.match.add(url.searchParams.get('name')!,false,undefined,cleanLoadout(acct.loadout,acct.owned)); if(!p) return fail('방이 가득 찼습니다');
      id=p.id; this.seats.set(id,{ws:null,uid,key:crypto.randomUUID(),queue:[],budget:6,gone:0,msgs:0,rtt:0});
    }
    const seat=this.seats.get(id)!; seat.ws=ws; seat.gone=0; seat.queue=[]; this.player(id)!.connected=true;
    ws.send(JSON.stringify({t:'welcome',id,size:this.match.size,code:this.code,rejoin:seat.key}));
    ws.addEventListener('message',e=>this.message(id,ws,e.data));
    const drop=()=>{ if(seat.ws!==ws) return; seat.ws=null; seat.gone=Date.now(); const p=this.player(id); if(p) p.connected=false; this.status(); };
    ws.addEventListener('close',drop); ws.addEventListener('error',drop);
    this.start(); this.status();
    return reply();
  }
  private player(id:number){return this.match!.players.find(p=>p.id===id);}
  private remove(id:number){const m=this.match!;m.players=m.players.filter(p=>p.id!==id);this.seats.delete(id);}
  private message(id:number,ws:WebSocket,data:unknown){
    const seat=this.seats.get(id); if(!seat||seat.ws!==ws||typeof data!=='string') return;
    if(data.length>4000||++seat.msgs>120){ws.close(1008,'flood');return;}
    let m:any; try{m=JSON.parse(data);}catch{return;}
    if(m.t==='cmds'&&Array.isArray(m.c)){
      for(const c of m.c.slice(0,12)){
        if(!c||![c.seq,c.b,c.yaw,c.pitch,c.view].every(Number.isFinite)) continue;
        seat.queue.push({seq:c.seq,b:c.b&511,yaw:c.yaw,pitch:c.pitch,s:Number.isInteger(c.s)?c.s:0,view:c.view});
      }
      if(seat.queue.length>30) seat.queue.splice(0,seat.queue.length-30);
    } else if(m.t==='ping'){ if(Number.isFinite(m.rtt)) seat.rtt=Math.min(1000,m.rtt); ws.send(JSON.stringify({t:'pong',ts:m.ts})); }
    else if(m.t==='fill') this.fill();
    else if(m.t==='vote'){ this.match!.vote(id,String(m.map)); }
    else if(m.t==='ready'){ if(this.match!.phase==='load'&&m.map===this.match!.map.id) this.match!.ready.add(id); }
    else if(m.t==='leave'){ this.remove(id); ws.close(1000,'left'); this.fill(true); this.status(); }
  }
  /** fill empty seats with server bots (on request, or to replace someone who left mid-match) */
  private fill(onlyMidMatch=false){
    const m=this.match!; if(onlyMidMatch&&(m.phase==='waiting'||![...this.seats.values()].some(s=>!s.bot))) return;
    while(!m.full){
      const p=m.add('BOT '+(m.players.length+1),true,undefined,botLoadout('normal'))!;
      this.seats.set(p.id,{ws:null,uid:'',key:'',queue:[],budget:0,gone:0,msgs:0,rtt:0,bot:new Bot(p.id,'normal',STYLES[p.id%3],this.board)});
    }
  }
  private start(){ if(this.loop) return; this.last=Date.now(); this.loop=setInterval(()=>this.step(),TICK*1000); }
  private step(){
    const m=this.match!, now=Date.now(); this.acc=Math.min(0.25,this.acc+(now-this.last)/1000); this.last=now;
    while(this.acc>=TICK){
      this.acc-=TICK; this.ticks++;
      if(this.ticks%30===0) for(const s of this.seats.values()) s.msgs=0;
      for(const [id,s] of this.seats){
        const p=this.player(id); if(!p) continue;
        if(s.bot){
          if(m.phase==='vote'&&!m.votes.has(id)&&Math.random()<0.02) m.vote(id,MAP_IDS[Math.floor(Math.random()*MAP_IDS.length)]);
          for(let i=0;i<2;i++) m.apply(p,s.bot.think(m)); continue; }
        if(s.gone&&now-s.gone>30000){ this.remove(id); this.fill(true); this.status(); continue; }
        // speed-hack protection: two commands of simulation per 1/30 s tick, small burst allowance
        s.budget=Math.min(12,s.budget+2);
        while(s.queue.length&&s.budget>=1){
          const c=s.queue.shift()!; s.budget--;
          // never rewind further than this player's latency plus interpolation delay
          c.view=Math.max(c.view!,m.time-Math.min(0.25,s.rtt/1000+0.15));
          m.apply(p,c);
        }
      }
      m.tick(TICK);
      // who actually played: a loser who quits before the last round still counts as a beaten opponent
      if(m.phase==='live') for(const [id,s] of this.seats){const p=this.player(id); if(!s.bot&&p) this.played.set(s.uid,p.team);}
      const over=m.events.find(e=>e.t==='match');
      if(over&&over.t==='match') this.finish(over.winner);
      this.broadcast();
    }
    if(![...this.seats.values()].some(s=>s.ws||(s.gone&&now-s.gone<30000))){
      clearInterval(this.loop); this.loop=null; this.match=null; this.seats.clear(); this.played.clear(); this.status();
    }
  }
  /** credits are granted by the server only, and only for beating a different human account */
  private async finish(winner:number){
    const m=this.match!;
    const humans=[...this.seats].filter(([,s])=>!s.bot).map(([id,s])=>({s,team:this.player(id)?.team}));
    this.lobby('/internal/result',{code:this.code,at:Date.now(),score:m.score,players:m.players.map(p=>({name:p.name,team:p.team,kills:p.kills,deaths:p.deaths,damage:p.damage,bot:p.bot}))});
    const played=this.played; this.played=new Map();
    for(const h of humans){
      if(h.team!==winner||!h.s.uid||![...played].some(([uid,team])=>team!==winner&&uid!==h.s.uid)) continue;
      const a=await this.lobby('/internal/reward',{uid:h.s.uid});
      try{h.s.ws?.send(JSON.stringify({t:'reward',credits:WIN_CREDITS,total:a.credits}));}catch{}
    }
  }
  private broadcast(){
    const m=this.match!; const r=(v:number)=>Math.round(v*1000)/1000;
    const msg=JSON.stringify({t:'snap',time:r(m.time),phase:m.phase,timer:r(m.timer),score:m.score,round:m.round,map:m.map.id,votes:Object.fromEntries(m.votes),w:m.weights(),
      pr:m.projectiles.map(q=>({id:q.id,k:q.kind,p:q.p.map(r),v:q.v.map(r),st:q.stuck})),sm:m.smokes.map(q=>({p:q.p.map(r),t:r(q.t)})),
      p:m.players.map((p:Player)=>({i:p.id,tm:p.team,n:p.name,b:p.bot,x:r(p.x),y:r(p.y),z:r(p.z),vx:r(p.vx),vy:r(p.vy),vz:r(p.vz),g:p.ground,yw:r(p.yaw),pt:r(p.pitch),hp:p.hp,al:p.alive,lo:p.lo,mg:p.mag,rs:p.res,s:p.slot,bl:r(p.blind),rl:r(p.reload),k:p.kills,d:p.deaths,dm:p.damage,ack:p.ack,c:p.connected})),
      ev:m.events as Ev[]});
    m.events=[];
    for(const s of this.seats.values()) if(s.ws){try{s.ws.send(msg);}catch{}}
  }
  private async lobby(path:string,body:object):Promise<any>{
    const stub=this.env.LOBBY.get(this.env.LOBBY.idFromName('global'));
    return (await stub.fetch('https://lobby'+path,{method:'POST',body:JSON.stringify(body)})).json();
  }
  private status(){
    const humans=[...this.seats.values()].filter(s=>!s.bot&&s.ws).length, size=this.match?.size??1;
    this.lobby('/internal/status',{code:this.code,humans,open:humans<size*2&&(!this.match||this.match.phase==='waiting')}).catch(()=>{});
  }
}

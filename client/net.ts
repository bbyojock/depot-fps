export interface NetPlayer{i:number;tm:number;n:string;b:boolean;x:number;y:number;z:number;vx:number;vy:number;vz:number;g:boolean;yw:number;pt:number;hp:number;al:boolean;lo:string[];mg:number[];rs:number[];s:number;bl:number;rl:number;k:number;d:number;dm:number;ack:number;c:boolean}
export interface Snap{t:'snap';time:number;phase:string;timer:number;score:[number,number];round:number;map:string;votes:Record<number,string>;w:number[];pr:{id:number;k:string;p:[number,number,number];v:[number,number,number];st:boolean}[];sm:{p:[number,number,number];t:number}[];p:NetPlayer[];ev:any[]}
/** server address: same origin by default, ?server= or VITE_SERVER for a separately hosted Worker */
export const SERVER=new URLSearchParams(location.search).get('server')??((import.meta as any).env?.VITE_SERVER||location.origin);

export async function online():Promise<boolean>{
  if(!navigator.onLine) return false;
  try{const r=await fetch(SERVER+'/api/health',{signal:AbortSignal.timeout(2500),cache:'no-store'});return r.ok&&((await r.json()) as any).ok===true;}catch{return false;}
}
export async function post(path:string,body:unknown):Promise<any>{
  const r=await fetch(SERVER+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  const j:any=await r.json(); if(!r.ok) throw new Error(j.error||r.statusText); return j;
}
export interface Account{token:string;name:string;credits:number;owned:string[];loadout:string[];}
/** the account lives on the server; the browser only keeps the signed token that names it */
export async function account(name:string,path='/api/account',body:Record<string,unknown>={}):Promise<Account>{
  let saved=''; try{saved=localStorage.getItem('account')??''}catch{}
  const got=await post(path,{token:saved,name,...body}); try{localStorage.setItem('account',got.token)}catch{}
  return got;
}
export class Net {
  ws!:WebSocket; ping=0; id=-1; code=''; size=1; private token=''; private rejoin=''; private closed=false; private timer:any; private tries=0;
  onSnap:(s:Snap)=>void=()=>{}; onWelcome:()=>void=()=>{}; onStatus:(s:string)=>void=()=>{}; onFail:(s:string)=>void=()=>{}; onReward:(got:number,total:number)=>void=()=>{};
  async start(name:string,how:{quick:number}|{create:number}|{join:string}){
    this.token=(await account(name)).token;
    const room:any='join' in how? await post('/api/join',{code:how.join}) : 'quick' in how? await post('/api/quick',{size:how.quick}) : await post('/api/create',{size:how.create});
    this.code=room.code; this.size=room.size; this.connect();
  }
  private connect(){
    const u=new URL(SERVER); u.protocol=u.protocol==='https:'?'wss:':'ws:'; u.pathname='/api/room/'+this.code;
    u.searchParams.set('token',this.token); if(this.rejoin) u.searchParams.set('rejoin',this.rejoin);
    const ws=this.ws=new WebSocket(u);
    ws.onmessage=e=>{
      const m=JSON.parse(e.data);
      if(m.t==='welcome'){this.id=m.id;this.size=m.size;this.rejoin=m.rejoin;this.tries=0;this.onStatus('');this.onWelcome();
        clearInterval(this.timer); this.timer=setInterval(()=>this.send({t:'ping',ts:performance.now(),rtt:this.ping}),1000);}
      else if(m.t==='snap') this.onSnap(m);
      else if(m.t==='reward') this.onReward(m.credits,m.total);
      else if(m.t==='pong') this.ping=performance.now()-m.ts;
      else if(m.t==='error'){this.closed=true;this.onFail(m.message);}
    };
    ws.onclose=()=>{
      clearInterval(this.timer); if(this.closed) return;
      if(++this.tries>6){this.onFail('서버 연결이 끊겼습니다');return;}
      this.onStatus(`재접속 중… (${this.tries})`); setTimeout(()=>{if(!this.closed)this.connect();},Math.min(4000,400*2**this.tries));
    };
  }
  send(m:unknown){ if(this.ws?.readyState===1) this.ws.send(JSON.stringify(m)); }
  leave(){ this.closed=true; this.send({t:'leave'}); clearInterval(this.timer); this.ws?.close(); }
}

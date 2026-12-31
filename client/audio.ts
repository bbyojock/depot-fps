import { raycastWorld } from '../shared/sim.ts';
import { isWet } from '../shared/map.ts';
import type { V3, GameMap } from '../shared/map.ts';
import { WEAPONS } from '../shared/weapons.ts';

/** All sounds are synthesised: no downloads, works offline. */
export class Audio3D {
  ctx:AudioContext|null=null; private master!:GainNode; private reverb!:ConvolverNode; private noise!:AudioBuffer; private ear:V3=[0,1.6,0]; map:GameMap|null=null;
  start(){
    if(this.ctx){this.ctx.resume();return;}
    const c=this.ctx=new AudioContext();
    this.master=c.createGain(); this.master.gain.value=0.7; const comp=c.createDynamicsCompressor(); this.master.connect(comp).connect(c.destination);
    this.noise=c.createBuffer(1,c.sampleRate*3,c.sampleRate); const d=this.noise.getChannelData(0); for(let i=0;i<d.length;i++) d[i]=Math.random()*2-1;
    const ir=c.createBuffer(2,c.sampleRate*1.7,c.sampleRate);
    for(let ch=0;ch<2;ch++){const x=ir.getChannelData(ch);let lp=0;for(let i=0;i<x.length;i++){const t=i/c.sampleRate;lp+=((Math.random()*2-1)-lp)*(0.6*Math.exp(-t*2)+0.08);x[i]=lp*Math.exp(-t*3.4)*(t<0.012?0:1);}}
    this.reverb=c.createConvolver(); this.reverb.buffer=ir; const wet=c.createGain(); wet.gain.value=0.5; this.reverb.connect(wet).connect(this.master);
    this.ambience();
  }
  private ambience(){
    const c=this.ctx!;
    const loop=(type:BiquadFilterType,freq:number,q:number,gain:number,lfo:number)=>{
      const s=c.createBufferSource(); s.buffer=this.noise; s.loop=true; const f=c.createBiquadFilter(); f.type=type; f.frequency.value=freq; f.Q.value=q;
      const g=c.createGain(); g.gain.value=gain; s.connect(f).connect(g).connect(this.master); s.start();
      const o=c.createOscillator(); o.frequency.value=lfo; const a=c.createGain(); a.gain.value=gain*0.5; o.connect(a).connect(g.gain); o.start();
    };
    loop('lowpass',220,0.5,0.09,0.07); loop('bandpass',640,3,0.012,0.13);
    const hum=c.createOscillator(); hum.frequency.value=100; const g=c.createGain(); g.gain.value=0.006; hum.connect(g).connect(this.master); hum.start();
  }
  listener(p:V3,yaw:number){
    this.ear=p; const c=this.ctx; if(!c) return; const l=c.listener, fx=-Math.sin(yaw), fz=-Math.cos(yaw);
    if(l.positionX){l.positionX.value=p[0];l.positionY.value=p[1];l.positionZ.value=p[2];l.forwardX.value=fx;l.forwardY.value=0;l.forwardZ.value=fz;l.upY.value=1;}
    else {(l as any).setPosition(...p);(l as any).setOrientation(fx,0,fz,0,1,0);}
  }
  /** output node for a sound at a position (null = the player's own), with occlusion and room send */
  private out(pos:V3|null,send:number){
    const c=this.ctx!; const g=c.createGain();
    let tail:AudioNode=g;
    if(pos){
      const d:V3=[pos[0]-this.ear[0],pos[1]-this.ear[1],pos[2]-this.ear[2]], l=Math.hypot(...d)||1;
      if(this.map&&raycastWorld(this.map,this.ear,[d[0]/l,d[1]/l,d[2]/l],l).t<l-0.3){const f=c.createBiquadFilter();f.type='lowpass';f.frequency.value=900;tail.connect(f);tail=f;}
      const p=new PannerNode(c,{panningModel:'HRTF',distanceModel:'inverse',refDistance:2.5,rolloffFactor:1.1,positionX:pos[0],positionY:pos[1],positionZ:pos[2]});
      tail.connect(p); tail=p;
    }
    tail.connect(this.master);
    // containers' aisles and the walls read as more enclosed than the open centre
    const s=c.createGain(); s.gain.value=send*(this.map?.indoor?1.3:0.4); tail.connect(s).connect(this.reverb);
    return g;
  }
  private burst(dest:AudioNode,t:number,dur:number,type:BiquadFilterType,freq:number,gain:number,q=0.7){
    const c=this.ctx!; const s=c.createBufferSource(); s.buffer=this.noise; const f=c.createBiquadFilter(); f.type=type; f.frequency.value=freq; f.Q.value=q;
    const g=c.createGain(); g.gain.setValueAtTime(gain,t); g.gain.exponentialRampToValueAtTime(0.001,t+dur); s.connect(f).connect(g).connect(dest); s.start(t,Math.random()*2,dur+0.02);
  }
  private tone(dest:AudioNode,t:number,dur:number,f0:number,f1:number,gain:number,type:OscillatorType='sine'){
    const c=this.ctx!; const o=c.createOscillator(); o.type=type; o.frequency.setValueAtTime(f0,t); o.frequency.exponentialRampToValueAtTime(Math.max(20,f1),t+dur);
    const g=c.createGain(); g.gain.setValueAtTime(gain,t); g.gain.exponentialRampToValueAtTime(0.001,t+dur); o.connect(g).connect(dest); o.start(t); o.stop(t+dur+0.02);
  }
  shot(pos:V3|null,id='k2'){ if(!this.ctx)return; const t=this.ctx.currentTime, o=this.out(pos,0.55), w=WEAPONS[id]; const g=pos?1.4:0.72;
    const big=id==='awm'||id==='k14'||id==='m870'||id==='deagle'||id==='revolver', small=id==='mp5'||id==='p90'||id==='glock'||id==='k5';
    if(w?.kind==='rocket'){ this.burst(o,t,0.9,'lowpass',900,g*1.3); this.tone(o,t,0.5,120,40,g); return; }
    this.burst(o,t,big?0.42:small?0.1:0.17,'lowpass',big?2400:small?5200:id==='ak47'?3000:3900,g*(big?1.35:1));
    this.burst(o,t,0.035,'highpass',small?3400:2500,g*0.65); this.tone(o,t,big?0.28:0.12,big?130:id==='ak47'?150:small?240:180,big?32:50,g*(big?1.2:0.85)); }
  boom(pos:V3){ if(!this.ctx)return; const t=this.ctx.currentTime, o=this.out(pos,0.8); this.burst(o,t,1.5,'lowpass',520,3.2); this.burst(o,t,0.25,'lowpass',3500,2); this.tone(o,t,0.9,90,24,2.4); }
  swing(pos:V3|null){ if(!this.ctx)return; const t=this.ctx.currentTime; this.burst(this.out(pos,0.1),t,0.16,'bandpass',1900,0.7,1.4); }
  toss(pos:V3|null){ if(!this.ctx)return; const t=this.ctx.currentTime; this.burst(this.out(pos,0.1),t,0.1,'bandpass',800,0.5,2); }
  hiss(pos:V3){ if(!this.ctx)return; this.burst(this.out(pos,0.2),this.ctx.currentTime,2.5,'highpass',2600,0.45); }
  ring(k:number){ if(!this.ctx)return; this.tone(this.master,this.ctx.currentTime,0.6+k*2.4,3900,3700,0.09*k+0.02); }
  splash(pos:V3|null){ if(!this.ctx)return; this.burst(this.out(pos,0.2),this.ctx.currentTime,0.14,'bandpass',1800,0.4,1); }
  step(pos:V3|null,x:number,y:number,z:number){ if(!this.ctx)return; const t=this.ctx.currentTime, o=this.out(pos,0.25), v=pos?1.5:0.45;
    if(y<0.05&&this.map&&isWet(this.map,x,z)){this.burst(o,t,0.18,'bandpass',1500,0.5*v,1.2);this.burst(o,t+0.03,0.12,'highpass',3000,0.18*v);}
    else if(y>0.4){this.burst(o,t,0.09,'bandpass',420,0.8*v,2);this.tone(o,t,0.09,190,110,0.2*v,'triangle');}
    else{this.burst(o,t,0.085,'lowpass',650,0.7*v);this.burst(o,t+0.012,0.05,'bandpass',2600,0.09*v);} }
  impact(pos:V3){ if(!this.ctx)return; const o=this.out(pos,0.3),t=this.ctx.currentTime; this.burst(o,t,0.08,'bandpass',2200,0.6,2); }
  reload(){ if(!this.ctx)return; const o=this.out(null,0.1),t=this.ctx.currentTime; for(const [d,f] of [[0.15,900],[0.95,1400],[1.55,2200]]) {this.burst(o,t+d,0.06,'bandpass',f,0.6,4);} }
  hit(head:boolean){ if(!this.ctx)return; const t=this.ctx.currentTime; this.tone(this.master,t,0.06,head?2400:1500,head?2000:1300,0.16,'square'); }
  cue(win:boolean){ if(!this.ctx)return; const t=this.ctx.currentTime; (win?[440,554,660]:[440,370,294]).forEach((f,i)=>this.tone(this.master,t+i*0.13,0.3,f,f,0.12,'triangle')); }
}

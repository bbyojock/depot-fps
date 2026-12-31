import { B_FWD,B_BACK,B_LEFT,B_RIGHT,B_JUMP,B_FIRE,B_RELOAD,B_WALK,B_ADS } from '../shared/sim.ts';

export const isTouch=matchMedia('(pointer:coarse)').matches;

interface Hooks{look:(dx:number,dy:number)=>void;pick:(slot:number)=>void;pause:()=>void;fill:()=>void;board:()=>void;holdAds:()=>boolean;resume:()=>void;}

export function createTouch(h:Hooks){
  const root=document.createElement('div'); root.id='touch'; root.hidden=true;
  root.innerHTML=`<div id="stick" hidden><i></i></div>
    <button data-b="fire" class="big">사격</button><button data-b="fire2">사격</button>
    <button data-b="ads">조준</button><button data-b="jump">점프</button><button data-b="reload">장전</button>
    <button data-b="pause">메뉴</button><button data-b="board">점수</button><button data-b="fill" hidden>봇 채우기</button>`;
  document.body.insertBefore(root,document.getElementById('vote'));
  const stick=root.querySelector('#stick') as HTMLElement, knob=stick.firstElementChild as HTMLElement;
  const btn=(n:string)=>root.querySelector(`[data-b="${n}"]`) as HTMLElement;
  type P={role:string;x:number;y:number};
  const pointers=new Map<number,P>();
  let move=0, ads=false, latch=0;
  const has=(r:string)=>[...pointers.values()].some(p=>p.role===r);
  const setAds=(v:boolean)=>{ads=v; btn('ads').classList.toggle('on',v);};
  function reset(){pointers.clear(); move=0; latch=0; setAds(false); stick.hidden=true; root.querySelectorAll('.down').forEach(e=>e.classList.remove('down'));}

  root.addEventListener('pointerdown',e=>{
    e.preventDefault(); h.resume();
    const el=(e.target as HTMLElement).closest('[data-b]') as HTMLElement|null;
    let role=el?.dataset.b??(e.clientX<innerWidth*0.45?'move':'look');
    if(role==='move'&&has('move')) role='look';
    if(role==='pause'){reset(); h.pause(); return;}
    if(role==='fill'){h.fill(); return;}
    if(role==='board'){h.board(); return;}
    try{root.setPointerCapture(e.pointerId);}catch{}
    pointers.set(e.pointerId,{role,x:e.clientX,y:e.clientY}); el?.classList.add('down');
    if(role==='fire'||role==='fire2') latch|=B_FIRE;
    if(role==='jump') latch|=B_JUMP;
    if(role==='reload') latch|=B_RELOAD;
    if(role==='ads'){ if(h.holdAds()) latch|=B_ADS; else setAds(!ads); }
    if(role==='move'){stick.hidden=false; stick.style.left=e.clientX+'px'; stick.style.top=e.clientY+'px'; knob.style.transform='';}
  });
  root.addEventListener('pointermove',e=>{
    const p=pointers.get(e.pointerId); if(!p) return;
    const dx=e.clientX-p.x, dy=e.clientY-p.y;
    if(p.role==='move'){
      const R=52, l=Math.hypot(dx,dy), k=l>R?R/l:1;
      knob.style.transform=`translate(${dx*k}px,${dy*k}px)`;
      move=0; if(l<12) return;
      if(-dy/l>0.38) move|=B_FWD; if(dy/l>0.38) move|=B_BACK; if(-dx/l>0.38) move|=B_LEFT; if(dx/l>0.38) move|=B_RIGHT;
      if(l<R*0.6) move|=B_WALK;
    } else {
      // dragging on the fire or aim button also turns the view
      h.look(dx,dy); p.x=e.clientX; p.y=e.clientY;
    }
  });
  const up=(e:PointerEvent)=>{
    const p=pointers.get(e.pointerId); if(!p) return; pointers.delete(e.pointerId);
    if(p.role==='move'){move=0; stick.hidden=true;}
    if(!has(p.role)) btn(p.role)?.classList.remove('down');
  };
  root.addEventListener('pointerup',up); root.addEventListener('pointercancel',up);
  // the weapon list doubles as the weapon switcher
  document.getElementById('slots')!.addEventListener('pointerdown',e=>{
    const el=(e.target as HTMLElement).closest('[data-slot]') as HTMLElement|null; if(!el) return;
    e.preventDefault(); setAds(false); h.pick(Number(el.dataset.slot));
  });

  return {
    reset,
    /** buttons for one simulation tick; taps shorter than a tick are kept until read */
    read(){
      let b=move|latch; latch=0;
      if(has('fire')||has('fire2')) b|=B_FIRE;
      if(has('jump')) b|=B_JUMP;
      if(ads||(h.holdAds()&&has('ads'))) b|=B_ADS;
      return b;
    },
    get aiming(){return ads;},
    show(v:boolean,waiting:boolean){ if(root.hidden===v){root.hidden=!v; if(!v) reset();} btn('fill').hidden=!waiting; },
  };
}

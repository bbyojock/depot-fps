export type Kind='gun'|'shotgun'|'rocket'|'melee'|'frag'|'smoke'|'flash'|'c4';
/** slot: 0 primary, 1 secondary, 2 melee, 3 throwable, 4 gadget */
export interface Weapon {
  id:string; name:string; slot:0|1|2|3|4; kind:Kind; price:number; dmg:number; head:number; rate:number; auto:boolean;
  mag:number; reserve:number; reload:number; spread:number; ads:number; kick:number; zoom:number; speed:number; range:number; scope?:boolean;
}
const W=(id:string,name:string,slot:Weapon['slot'],kind:Kind,price:number,dmg:number,rpm:number,o:Partial<Weapon>={}):Weapon=>
  ({id,name,slot,kind,price,dmg,head:2.6,rate:60/rpm,auto:true,mag:30,reserve:120,reload:2.1,spread:0.011,ads:0.0025,kick:1,zoom:1.45,speed:1,range:30,...o});
export const LIST:Weapon[]=[
  W('k2','K2 소총',0,'gun',0,24,650),
  W('ak47','AK-47',0,'gun',1800,31,600,{kick:1.55,spread:0.014,reload:2.4,speed:0.96}),
  W('ak12','AK-12',0,'gun',2200,27,700,{kick:1.15}),
  W('m4a1','M4A1',0,'gun',2000,23,800,{kick:0.8,spread:0.009}),
  W('scar','SCAR-H',0,'gun',2400,36,520,{mag:20,reserve:80,kick:1.5,range:45,speed:0.94}),
  W('mp5','MP5 기관단총',0,'gun',1200,21,850,{kick:0.65,spread:0.013,range:16,speed:1.08,reload:1.8}),
  W('p90','P90',0,'gun',1600,19,950,{mag:50,reserve:150,kick:0.6,spread:0.015,range:18,speed:1.07,reload:2.6}),
  W('m870','M870 산탄총',0,'shotgun',1400,15,70,{auto:false,mag:6,reserve:30,reload:2.8,spread:0.055,ads:0.045,kick:3,range:9,head:1.5}),
  W('k14','K14 저격총',0,'gun',2800,90,42,{auto:false,mag:5,reserve:25,reload:3,spread:0.06,ads:0.0004,kick:3.4,zoom:4.2,range:90,speed:0.92,scope:true}),
  W('awm','AWM 저격총',0,'gun',3800,115,34,{auto:false,mag:5,reserve:20,reload:3.3,spread:0.07,ads:0.0002,kick:4,zoom:5.5,range:120,speed:0.88,scope:true}),
  W('m249','M249 경기관총',0,'gun',3200,24,780,{mag:100,reserve:200,reload:4.6,kick:1.1,spread:0.022,ads:0.007,speed:0.84}),
  W('rpg','RPG-7',0,'rocket',4500,140,60,{auto:false,mag:1,reserve:3,reload:2.8,spread:0.008,kick:4,speed:0.86}),
  W('k5','K5 권총',1,'gun',0,26,400,{auto:false,mag:13,reserve:65,reload:1.5,kick:0.9,range:14,speed:1.06,zoom:1.2}),
  W('glock','글록 18',1,'gun',700,18,900,{mag:19,reserve:76,reload:1.6,spread:0.018,range:12,speed:1.06,zoom:1.2}),
  W('deagle','데저트 이글',1,'gun',1500,55,220,{auto:false,mag:7,reserve:35,reload:1.9,kick:3,range:25,zoom:1.2}),
  W('revolver','.357 리볼버',1,'gun',1100,62,130,{auto:false,mag:6,reserve:30,reload:2.6,kick:2.6,range:28,zoom:1.2}),
  W('knife','대검',2,'melee',0,45,110,{mag:0,reserve:0,speed:1.15,head:1}),
  W('axe','손도끼',2,'melee',900,70,75,{mag:0,reserve:0,speed:1.1,head:1.3}),
  W('katana','카타나',2,'melee',2500,80,90,{mag:0,reserve:0,speed:1.14,head:1.3}),
  W('frag','K413 수류탄',3,'frag',0,120,55,{auto:false,mag:1,reserve:0,speed:1.05}),
  W('smoke','연막탄',3,'smoke',600,0,55,{auto:false,mag:1,reserve:1,speed:1.05}),
  W('flash','섬광탄',3,'flash',800,0,55,{auto:false,mag:1,reserve:1,speed:1.05}),
  W('c4','C4 폭약',4,'c4',2000,200,60,{auto:false,mag:1,reserve:1,speed:1.02}),
];
export const WEAPONS:Record<string,Weapon>=Object.fromEntries(LIST.map(w=>[w.id,w]));
export const SLOT_NAMES=['주무기','보조무기','근접무기','투척무기','장비'];
export const FREE=LIST.filter(w=>!w.price).map(w=>w.id);
export const DEFAULT_LOADOUT=['k2','k5','knife','frag',''];
export const WIN_CREDITS=600, START_CREDITS=1000;
/** accept only owned weapons in their own slot */
export function cleanLoadout(lo:unknown,owned?:string[]):string[]{
  return DEFAULT_LOADOUT.map((d,i)=>{const id=Array.isArray(lo)?lo[i]:undefined; const w=typeof id==='string'?WEAPONS[id]:undefined;
    return w&&w.slot===i&&(!owned||!w.price||owned.includes(w.id))?w.id:d;});
}

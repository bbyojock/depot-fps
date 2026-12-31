/** Six symmetric arenas. One source of truth for render, collision, bake and navigation. */
export type Mat = 'floor'|'wall'|'brick'|'metal'|'rust'|'wood'|'contRed'|'contBlue'|'contGreen'|'hazard'|'roof'|'sand'|'snow'|'asphalt'|'stone';
export type V3 = [number,number,number];
export interface Box { min:V3; max:V3; mat:Mat; solid:boolean; }
export interface Barrel { x:number; z:number; r:number; h:number; mat:Mat; }
export interface Lamp { min:V3; max:V3; color:V3; intensity:number; }
export interface GameMap {
  id:string; name:string; desc:string; X:number; Z:number; H:number; indoor:boolean;
  boxes:Box[]; barrels:Barrel[]; lamps:Lamp[]; solids:Box[];
  spawns:{x:number;z:number;yaw:number}[][]; puddles:[number,number,number,number][];
  sun:V3; sunColor:V3; sky:V3; env:V3;
}
export const MAP_IDS=['depot','harbor','town','desert','bunker','snow'] as const;
export const MAP_NAMES:Record<string,[string,string]>={
  depot:['창고','실내 · 천창과 컨테이너'], harbor:['항만','야외 · 컨테이너 미로, 장거리'], town:['시가지','야외 · 건물과 골목'],
  desert:['사막 기지','야외 · 넓은 개활지'], bunker:['지하 벙커','실내 · 좁은 통로 근접전'], snow:['설원 연구소','야외 · 눈밭과 연구동'],
};
const norm=(v:V3):V3=>{const l=Math.hypot(...v);return [v[0]/l,v[1]/l,v[2]/l]};

class Builder {
  boxes:Box[]=[]; barrels:Barrel[]=[]; lamps:Lamp[]=[];
  add(x0:number,y0:number,z0:number,x1:number,y1:number,z1:number,mat:Mat,solid=true){this.boxes.push({min:[x0,y0,z0],max:[x1,y1,z1],mat,solid});}
  /** add a box and its 180-degree rotated twin, so both teams get identical geometry */
  sym(x0:number,y0:number,z0:number,x1:number,y1:number,z1:number,mat:Mat,solid=true){this.add(x0,y0,z0,x1,y1,z1,mat,solid);this.add(-x1,y0,-z1,-x0,y1,-z0,mat,solid);}
  container(x0:number,z0:number,x1:number,z1:number,mat:Mat,y=0){
    this.sym(x0,y,z0,x1,y+2.6,z1,mat);
    for(const x of [x0,x1]) for(const z of [z0,z1]) this.sym(x-0.07,y,z-0.07,x+0.07,y+2.68,z+0.07,'rust',false);
    for(const h of [y,y+2.56]){ for(const z of [z0,z1]) this.sym(x0,h,z-0.05,x1,h+0.1,z+0.05,'rust',false); for(const x of [x0,x1]) this.sym(x-0.05,h,z0,x+0.05,h+0.1,z1,'rust',false); }
  }
  crates(x:number,z:number){ this.sym(x,0,z,x+1.2,1.2,z+1.2,'wood'); this.sym(x+1.2,0,z,x+2.2,1,z+1,'wood'); this.sym(x+0.2,1.2,z+0.2,x+1.1,2.1,z+1.1,'wood'); }
  barrel(...pts:[number,number][]){for(const [x,z] of pts) this.barrels.push({x,z,r:0.33,h:0.95,mat:'rust'},{x:-x,z:-z,r:0.33,h:0.95,mat:'rust'});}
  lamp(x:number,y:number,z:number){
    this.lamps.push({min:[x-0.6,y,z-0.15],max:[x+0.6,y+0.1,z+0.15],color:[1,0.78,0.52],intensity:42});
    this.add(x-0.68,y+0.1,z-0.2,x+0.68,y+0.18,z+0.2,'metal',false);
  }
  /** hollow building with a door in each wall and window slits; flat roof */
  house(x0:number,z0:number,x1:number,z1:number,h:number,mat:Mat,twin=true){
    const t=0.3, D=1.5, put=(a:number,b:number,c:number,d:number,e:number,f:number,m:Mat=mat)=>twin?this.sym(a,b,c,d,e,f,m):this.add(a,b,c,d,e,f,m);
    const wallX=(z:number)=>{const m=(x0+x1)/2; put(x0,0,z,m-D/2,h,z+t); put(m+D/2,0,z,x1,h,z+t); put(m-D/2,2.3,z,m+D/2,h,z+t);};
    const wallZ=(x:number)=>{const m=(z0+z1)/2; put(x,0,z0+t,x+t,h,m-D/2); put(x,0,m+D/2,x+t,h,z1-t); put(x,2.3,m-D/2,x+t,h,m+D/2);};
    wallX(z0); wallX(z1-t); wallZ(x0); wallZ(x1-t);
    put(x0-0.15,h,z0-0.15,x1+0.15,h+0.25,z1+0.15,'roof');
  }
  perimeter(X:number,Z:number,h:number,mat:Mat){
    this.sym(-X-0.5,0,-Z-0.5,-X,h,Z+0.5,mat); this.sym(-X,0,-Z-0.5,X,h,-Z,mat);
    for(let x=-X;x<X;x+=5.6) this.sym(x,0,-Z,x+0.5,h+0.3,-Z+0.25,mat);
  }
}

interface Def { X:number; Z:number; H:number; indoor?:boolean; floor:Mat; sun:V3; sunColor:V3; sky:V3; env?:V3; puddles:[number,number,number,number][]; build:(b:Builder)=>void; }
const DEFS:Record<string,Def>={
  depot:{X:20,Z:14,H:7,indoor:true,floor:'floor',sun:[0.32,0.83,0.46],sunColor:[13,10.6,8],sky:[3,4,5.6],env:[0,2.6,3.5],
    puddles:[[-7,0.5,3.2,2.2],[7,-0.5,3.2,2.2],[0,6,2.6,1.6],[0,-6,2.6,1.6],[-15,10,2,1.5],[15,-10,2,1.5]],
    build(b){
      b.sym(-20.5,0,-14.5,-20,7,14.5,'wall'); b.sym(-20,0,-14.5,20,2.6,-14,'brick'); b.sym(-20,4.6,-14.5,20,7,-14,'wall');
      for(const x of [-20,-14.4,-8.8,-3.2,2.4,8,13.6,19.2]) b.sym(x,2.6,-14.5,x+0.8,4.6,-14,'wall');
      for(const [a,c] of [[-14.5,-9.2],[-7.4,-2.4],[2.4,7.4],[9.2,14.5]]) b.add(-20.5,7,a,20.5,7.3,c,'roof');
      for(const x of [-20.5,-10.5,-0.5,9.5,19.5]) for(const [a,c] of [[-9.2,-7.4],[-2.4,2.4],[7.4,9.2]]) b.add(x,7,a,x+1,7.3,c,'roof');
      for(const x of [-12,-4,4,12]) b.add(x-0.1,6.55,-14,x+0.1,7,14,'rust',false);
      for(const x of [-12,-4]) for(const z of [-13.8,-5]) b.sym(x-0.18,0,z-0.18,x+0.18,6.55,z+0.18,'rust');
      b.container(-9,-6.2,-3,-3.8,'contRed'); b.container(-3.5,-12.4,-1.1,-7.4,'contBlue'); b.add(-1.3,0,-1.2,1.3,2.6,1.2,'contGreen');
      b.crates(-13,1.5); b.crates(-7.2,4.5); b.crates(-15.5,-8);
      b.sym(-6,0,9,-1.8,1.15,9.6,'wall'); b.sym(-10.5,0,-1.6,-9.8,1.15,1.6,'wall');
      b.sym(-15,0,-2.2,-14.6,2.4,2.2,'brick'); b.sym(-12,0,7.5,-11.6,3,14,'brick'); b.sym(-14.62,0,-2.25,-14.55,0.35,2.25,'hazard',false);
      for(const x of [-14,0,14]) for(const z of [-10.5,0,10.5]) if(x||z) b.lamp(x,5.9,z);
      b.barrel([-17.8,11.8],[-17,11.2],[-9.5,12.8],[-2.2,5.2],[-13.2,-12.6],[-18.6,-11.5]);
    }},
  harbor:{X:28,Z:19,H:9,floor:'asphalt',sun:[-0.45,0.62,0.5],sunColor:[14,10.5,7],sky:[2.6,3.9,6.2],
    puddles:[[-12,3,4,2.5],[12,-3,4,2.5],[0,9,3,2],[0,-9,3,2],[-22,-12,3,2],[22,12,3,2]],
    build(b){
      b.perimeter(28,19,4,'wall');
      b.container(-21,-10,-15,-7.6,'contBlue'); b.container(-20,5,-17.6,11,'contRed'); b.container(-13,-4,-7,-1.6,'contGreen');
      b.container(-13,-4,-7,-1.6,'contRed',2.6); b.container(-12,8,-6,10.4,'contBlue'); b.container(-6,-14,-3.6,-8,'contRed');
      b.container(-4,3,2,5.4,'contGreen'); b.container(6,12,12,14.4,'contGreen'); b.container(-24,14,-18,16.4,'contRed');
      b.crates(-17,0); b.crates(-3,13); b.crates(-10,-13); b.sym(-23,0,-2.5,-22.6,2.2,2.5,'wall');
      b.barrel([-25,17],[-24,17.3],[-8,3.5],[-2,-4],[-16,-16]);
      // gantry crane legs
      for(const z of [-16,16]) b.sym(-9,0,z-0.3,-8.4,8,z+0.3,'rust'); b.sym(-9,8,-16,-8.4,8.6,16,'hazard',false);
    }},
  town:{X:26,Z:18,H:8,floor:'asphalt',sun:[0.5,0.68,-0.35],sunColor:[13,11,8.5],sky:[3,4.2,6],
    puddles:[[-6,0,3,2],[6,0,3,2],[-18,10,2.5,1.8],[18,-10,2.5,1.8],[0,13,2.5,1.5],[0,-13,2.5,1.5]],
    build(b){
      b.perimeter(26,18,5,'brick');
      b.house(-17,-13,-10,-5,3.4,'brick'); b.house(-15,4,-8,11,3,'stone'); b.house(-5,-14,1,-9,3.2,'wall');
      b.house(-3,-3,3,3,3,'brick',false);
      b.sym(-7,0,-6,-6.6,2.6,-1,'stone'); b.sym(-20,0,-1.8,-19.6,2.3,1.8,'brick');
      b.sym(-9,0,13,-3,1.2,13.5,'stone'); b.sym(-23,0,8,-19,1.2,8.5,'stone');
      b.crates(-22,-9); b.crates(-6,6); b.barrel([-9,0],[-24,16],[-12,-16],[-1,8]);
      for(const [x,z] of [[-8,-15],[-18,14],[-6,11]]) { b.sym(x,0,z,x+0.18,4.2,z+0.18,'metal'); }
    }},
  desert:{X:28,Z:20,H:8,floor:'sand',sun:[0.55,0.75,0.3],sunColor:[16,12.5,8.5],sky:[3.4,4.4,6],puddles:[[-3,7,2.6,1.8],[3,-7,2.6,1.8]],
    build(b){
      b.perimeter(28,20,4,'stone');
      b.house(-19,-14,-11,-7,3,'stone'); b.house(-4,-4,4,4,3.2,'stone',false);
      // watchtower
      for(const [x,z] of [[-14,8],[-11,8],[-14,11],[-11,11]]) b.sym(x,0,z,x+0.25,4,z+0.25,'wood');
      b.sym(-14.2,4,7.8,-10.55,4.2,11.45,'wood'); b.sym(-14.2,4.2,7.8,-10.55,5.1,8,'wood'); b.sym(-14.2,4.2,11.25,-10.55,5.1,11.45,'wood');
      for(const [x,z,w,d] of [[-22,-4,0.7,5],[-9,-2,0.7,4],[-9,14,5,0.7],[-3,-13,5,0.7],[-18,3,3,0.7],[-8,-9,0.7,3],[-24,12,3,0.7]]) b.sym(x,0,z,x+w,1.15,z+d,'stone');
      b.container(2,13,8,15.4,'contGreen'); b.crates(-7,4); b.crates(-22,-17); b.barrel([-20,8],[-6,-17],[-5,11],[-26,-18]);
    }},
  bunker:{X:22,Z:16,H:4.2,indoor:true,floor:'floor',sun:[0.2,0.95,0.2],sunColor:[10,9,8],sky:[1.6,2.2,3],env:[0,2,6],
    puddles:[[-10,0,3,1.6],[10,0,3,1.6],[0,11,3,1.4],[0,-11,3,1.4],[-18,-12,2,1.4],[18,12,2,1.4]],
    build(b){
      b.perimeter(22,16,4.2,'wall');
      // roof slabs with narrow ventilation shafts
      for(const [a,c] of [[-16.5,-9],[-8,-0.6],[0.6,8],[9,16.5]]) b.add(-22.5,4.2,a,22.5,4.5,c,'wall');
      for(const x of [-22.5,-8,6.5,21]) for(const [a,c] of [[-9,-8],[-0.6,0.6],[8,9]]) b.add(x,4.2,a,x+1.5,4.5,c,'wall');
      for(const [x0,z0,x1,z1] of [[-15,-16,-14.5,-10],[-15,-7,-14.5,-2],[-15,2,-14.5,9],[-10,-9,-4,-8.5],[-1.5,-9,4,-8.5],[-9,-5,-8.5,3],[-9,6,-8.5,12],[-6,3,-2,3.5],[-3,11,-2.5,16]]) b.sym(x0,0,z0,x1,4.2,z1,'wall');
      b.sym(-4,0,-3,-3.4,4.2,-2.4,'hazard'); b.add(-1.2,0,-1.2,1.2,1.2,1.2,'contGreen');
      b.crates(-13,-14); b.crates(-7,13); b.crates(-20,6); b.barrel([-20,-14],[-10,1],[-2,7],[-13,12]);
      for(const [x,z] of [[-17,0],[-7,-12],[-5,8]]) { b.lamp(x,3.9,z); b.lamp(-x,3.9,-z); }
      b.lamp(0,3.9,4); b.lamp(0,3.9,-4);
    }},
  snow:{X:26,Z:18,H:8,floor:'snow',sun:[-0.6,0.48,-0.4],sunColor:[9,8.8,9],sky:[3.6,4.3,5.6],puddles:[[-9,-2,3,2],[9,2,3,2],[0,11,2.5,1.5],[0,-11,2.5,1.5]],
    build(b){
      b.perimeter(26,18,4,'wall');
      b.house(-18,4,-10,12,3.2,'wall'); b.house(-6,-14,2,-8,3.4,'stone'); b.house(-3,-2.5,3,2.5,3,'wall',false);
      b.container(-17,-9,-11,-6.6,'contRed'); b.container(-8,4,-5.6,10,'contBlue');
      for(const [x,z] of [[-21,-12],[-13,-1],[-6,-5],[-3,14],[-22,3],[-10,15]]) { b.sym(x,0,z,x+2.4,1,z+1,'snow'); b.sym(x+0.3,1,z+0.2,x+2,1.35,z+0.8,'snow'); }
      b.crates(-23,13); b.crates(-9,-17); b.barrel([-24,-16],[-7,0],[-2,7],[-19,0]);
      for(const z of [-10,10]) { b.sym(-23,0,z,-22.8,6,z+0.2,'metal'); b.sym(-23.4,6,z-0.1,-22.4,6.15,z+0.3,'metal',false); }
    }},
};

const cache=new Map<string,GameMap>();
export function getMap(id:string):GameMap{
  const got=cache.get(id); if(got) return got;
  const d=DEFS[id]??DEFS.depot, b=new Builder(); const [name,desc]=MAP_NAMES[id]??MAP_NAMES.depot;
  b.add(-d.X-0.5,-0.5,-d.Z-0.5,d.X+0.5,0,d.Z+0.5,d.floor); d.build(b);
  const solids=[...b.boxes.filter(x=>x.solid),...b.barrels.map(x=>({min:[x.x-x.r*0.9,0,x.z-x.r*0.9] as V3,max:[x.x+x.r*0.9,x.h,x.z+x.r*0.9] as V3,mat:x.mat,solid:true}))];
  const sx=d.X-2;
  const m:GameMap={id,name,desc,X:d.X,Z:d.Z,H:d.H,indoor:!!d.indoor,boxes:b.boxes,barrels:b.barrels,lamps:b.lamps,solids,puddles:d.puddles,
    sun:norm(d.sun),sunColor:d.sunColor,sky:d.sky,env:d.env??[0,3,8],
    spawns:[[{x:-sx,z:-3.5,yaw:-Math.PI/2},{x:-sx,z:3.5,yaw:-Math.PI/2}],[{x:sx,z:3.5,yaw:Math.PI/2},{x:sx,z:-3.5,yaw:Math.PI/2}]]};
  cache.set(id,m); return m;
}
export const isWet=(m:GameMap,x:number,z:number)=>m.puddles.some(([px,pz,rx,rz])=>((x-px)/rx)**2+((z-pz)/rz)**2<1);

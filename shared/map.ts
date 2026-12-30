/** "Depot": 40x28 m symmetric warehouse. One source of truth for render, collision, bake and navigation. */
export type Mat = 'floor'|'wall'|'brick'|'metal'|'rust'|'wood'|'contRed'|'contBlue'|'contGreen'|'hazard'|'roof'|'lamp';
export type V3 = [number,number,number];
export interface Box { min:V3; max:V3; mat:Mat; solid:boolean; }
export interface Barrel { x:number; z:number; r:number; h:number; mat:Mat; }
export interface Lamp { min:V3; max:V3; color:V3; intensity:number; }

export const BOUNDS = { x:20, z:14, h:7 };
export const SUN_DIR: V3 = (()=>{const v:V3=[0.32,0.83,0.46];const l=Math.hypot(...v);return [v[0]/l,v[1]/l,v[2]/l]})();
export const SUN_COLOR: V3 = [13.0,10.6,8.0];
export const SKY_COLOR: V3 = [3.0,4.0,5.6];

export const boxes: Box[] = [];
export const barrels: Barrel[] = [];
export const lamps: Lamp[] = [];
const add=(x0:number,y0:number,z0:number,x1:number,y1:number,z1:number,mat:Mat,solid=true)=>
  boxes.push({min:[x0,y0,z0],max:[x1,y1,z1],mat,solid});
/** add a box and its 180-degree rotated twin, so both teams get identical geometry */
const sym=(x0:number,y0:number,z0:number,x1:number,y1:number,z1:number,mat:Mat,solid=true)=>{
  add(x0,y0,z0,x1,y1,z1,mat,solid); add(-x1,y0,-z1,-x0,y1,-z0,mat,solid);
};

// shell
add(-20.5,-0.5,-14.5, 20.5,0,14.5,'floor');
sym(-20.5,0,-14.5, -20,7,14.5,'wall');
sym(-20,0,-14.5, 20,2.6,-14,'brick');
sym(-20,4.6,-14.5, 20,7,-14,'wall');
for (const x of [-20,-14.4,-8.8,-3.2,2.4,8,13.6,19.2]) sym(x,2.6,-14.5, x+0.8,4.6,-14,'wall'); // clerestory windows
// roof with long skylights (sun shafts)
for (const [a,b] of [[-14.5,-9.2],[-7.4,-2.4],[2.4,7.4],[9.2,14.5]]) add(-20.5,7,a, 20.5,7.3,b,'roof');
for (const x of [-20.5,-10.5,-0.5,9.5,19.5]) { for (const [a,b] of [[-9.2,-7.4],[-2.4,2.4],[7.4,9.2]]) add(x,7,a, x+1,7.3,b,'roof'); }
// steel trusses and columns
for (const x of [-12,-4,4,12]) { add(x-0.1,6.55,-14, x+0.1,7,14,'rust',false); }
for (const x of [-12,-4]) for (const z of [-13.8,-5]) sym(x-0.18,0,z-0.18, x+0.18,6.55,z+0.18,'rust');
// shipping containers (mid cover)
sym(-9,0,-6.2, -3,2.6,-3.8,'contRed');
sym(-3.5,0,-12.4, -1.1,2.6,-7.4,'contBlue');
add(-1.3,0,-1.2, 1.3,2.6,1.2,'contGreen');
// container frames
const frame=(x0:number,z0:number,x1:number,z1:number,m:Mat)=>{
  for(const x of [x0,x1]) for(const z of [z0,z1]) sym(x-0.07,0,z-0.07,x+0.07,2.68,z+0.07,m,false);
  for(const z of [z0,z1]) for(const y of [0,2.56]) sym(x0,y,z-0.05,x1,y+0.1,z+0.05,m,false);
  for(const x of [x0,x1]) for(const y of [0,2.56]) sym(x-0.05,y,z0,x+0.05,y+0.1,z1,m,false);
};
frame(-9,-6.2,-3,-3.8,'rust'); frame(-3.5,-12.4,-1.1,-7.4,'rust');
// crates (1 m high ones can be jumped on)
sym(-13,0,1.5, -11.8,1.2,2.7,'wood'); sym(-11.8,0,1.5, -10.8,1,2.5,'wood'); sym(-12.8,1.2,1.7, -11.9,2.1,2.6,'wood');
sym(-7.2,0,4.5, -5.8,1.4,5.9,'wood'); sym(-5.8,0,4.7, -4.8,0.9,5.7,'wood');
sym(-15.5,0,-8, -14.1,1.4,-6.6,'wood'); sym(-7,0,-11, -6,1,-10,'wood');
// low concrete barriers
sym(-6,0,9, -1.8,1.15,9.6,'wall'); sym(-10.5,0,-1.6, -9.8,1.15,1.6,'wall');
// spawn screens
sym(-15,0,-2.2, -14.6,2.4,2.2,'brick'); sym(-12,0,7.5, -11.6,3,14,'brick');
// hazard strips and rails
sym(-14.62,0.0,-2.25, -14.55,0.35,2.25,'hazard',false);
sym(-20,3.2,6, -19.7,3.35,13,'rust',false);
// lamps: hanging industrial fixtures
for (const x of [-14,0,14]) for (const z of [-10.5,0,10.5]) {
  if (x===0&&z===0) continue;
  lamps.push({min:[x-0.6,5.9,z-0.15],max:[x+0.6,6.0,z+0.15],color:[1,0.78,0.52],intensity:42});
  add(x-0.68,6.0,z-0.2, x+0.68,6.08,z+0.2,'metal',false);
  add(x-0.015,6.08,z-0.015, x+0.015,7,z+0.015,'metal',false);
}
// barrels
for (const [x,z] of [[-17.8,11.8],[-17,11.2],[-9.5,12.8],[-2.2,5.2],[-13.2,-12.6],[-12.6,-11.9],[-18.6,-11.5]]) {
  barrels.push({x,z,r:0.33,h:0.95,mat:'rust'},{x:-x,z:-z,r:0.33,h:0.95,mat:'rust'});
}
/** collision set: solid boxes plus barrels as tight boxes */
export const solids: Box[] = [
  ...boxes.filter(b=>b.solid),
  ...barrels.map(b=>({min:[b.x-b.r*0.9,0,b.z-b.r*0.9] as V3,max:[b.x+b.r*0.9,b.h,b.z+b.r*0.9] as V3,mat:b.mat,solid:true})),
];
export const SPAWNS: {x:number;z:number;yaw:number}[][] = [
  [{x:-18,z:-3.5,yaw:-Math.PI/2},{x:-18,z:3.5,yaw:-Math.PI/2}],
  [{x:18,z:3.5,yaw:Math.PI/2},{x:18,z:-3.5,yaw:Math.PI/2}],
];
/** puddles: centre x, z, radius x, radius z */
export const PUDDLES: [number,number,number,number][] = [[-7,0.5,3.2,2.2],[7,-0.5,3.2,2.2],[0,6,2.6,1.6],[0,-6,2.6,1.6],[-15,10,2,1.5],[15,-10,2,1.5]];
export const isWet=(x:number,z:number)=>PUDDLES.some(([px,pz,rx,rz])=>((x-px)/rx)**2+((z-pz)/rz)**2<1);

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Renderer } from './renderer.ts';
import { WEAPONS } from '../shared/weapons.ts';

type M=THREE.Material;
const v=(x:number,y:number,z:number)=>new THREE.Vector3(x,y,z);
/** side silhouette given as [forward-negative z, y] points, extruded to a width with chamfered edges */
function prof(m:M,pts:[number,number][],w:number,x=0,bevel=Math.min(0.006,w*0.22)){
  const s=new THREE.Shape(); pts.forEach(([z,y],i)=>s[i?'lineTo':'moveTo'](z,y));
  const depth=Math.max(0.001,w-bevel*2);
  const g=new THREE.ExtrudeGeometry(s,{depth,bevelEnabled:true,bevelSize:bevel,bevelOffset:-bevel,bevelThickness:bevel,bevelSegments:2,curveSegments:10});
  g.translate(0,0,-depth/2); g.rotateY(-Math.PI/2);
  const mesh=new THREE.Mesh(g,m); mesh.position.x=x; return mesh;
}
const rect=(m:M,z0:number,z1:number,y0:number,y1:number,w:number,x=0)=>prof(m,[[z0,y0],[z1,y0],[z1,y1],[z0,y1]],w,x);
const tube=(m:M,z0:number,z1:number,r:number,y=0,x=0,r2=r,seg=20)=>{const g=new THREE.CylinderGeometry(r,r2,Math.abs(z1-z0),seg).rotateX(Math.PI/2);const mesh=new THREE.Mesh(g,m);mesh.position.set(x,y,(z0+z1)/2);return mesh;};
const ball=(m:M,r:number,x:number,y:number,z:number)=>{const mesh=new THREE.Mesh(new THREE.SphereGeometry(r,20,14),m);mesh.position.set(x,y,z);return mesh;};
function limb(a:THREE.Vector3,b:THREE.Vector3,r:number,m:M){
  const d=b.clone().sub(a); const mesh=new THREE.Mesh(new THREE.CapsuleGeometry(r,d.length(),6,14),m);
  mesh.position.copy(a).addScaledVector(d,0.5); mesh.quaternion.setFromUnitVectors(v(0,1,0),d.normalize()); return mesh;
}
/** collapse the direct mesh children of every group into one mesh per material */
export function mergeByMaterial(group:THREE.Object3D){
  for(const c of [...group.children]) if((c as THREE.Group).isGroup) mergeByMaterial(c);
  const by=new Map<M,THREE.Mesh[]>();
  for(const c of group.children){const m=c as THREE.Mesh; if(m.isMesh&&!(m as any).isInstancedMesh&&!m.children.length){const k=m.material as M;if(!by.has(k))by.set(k,[]);by.get(k)!.push(m);}}
  for(const [mat,list] of by){
    if(list.length<2) continue;
    const geos=list.map(m=>{m.updateMatrix();const g=m.geometry.index?m.geometry.toNonIndexed():m.geometry.clone();return g.applyMatrix4(m.matrix);});
    const merged=mergeGeometries(geos); if(!merged) continue;
    list.forEach(m=>group.remove(m)); group.add(new THREE.Mesh(merged,mat));
  }
}

type Kit=ReturnType<typeof makeKit>;
const kits=new Map<string,Kit>();
function makeKit(r:Renderer,view:boolean){
  const mk=(mat:string|null,color:number,o:{rough?:number;metal?:number;emissive?:[number,number,number]}={})=>r.material(mat,{color,view,...o});
  return {
    steel:mk('gun',0x3a3c40), dark:mk('gun',0x1e1f22), bright:mk('gun',0xb9bcc2), poly:mk('poly',0x1b1c1e), tan:mk('poly',0x8a7353), green:mk('poly',0x4a5236),
    wood:mk('grain',0xffffff), brass:mk('gun',0xb8923a), red:mk(null,0x100000,{emissive:[14,0.5,0.2]}), lens:mk(null,0x0a1418,{rough:0.04,metal:0.9}),
  };
}
const kit=(r:Renderer,view:boolean)=>{const key=view?'v':'w';let k=kits.get(key);if(!k)kits.set(key,k=makeKit(r,view));return k;};

export interface Model{group:THREE.Group;muzzle:THREE.Vector3;sight:number;grip:THREE.Vector3;fore:THREE.Vector3|null;}
interface Rifle{body:keyof Kit;furn:keyof Kit;hand:number;barrel:number;stock:'fold'|'fixed'|'slide'|'thumb'|'skeleton';mag:'curve'|'straight'|'short'|'drum'|'box';sight:'reflex'|'ak'|'carry'|'scope';muzzle:'brake'|'slant'|'long'|'plain';}
const RIFLES:Record<string,Rifle>={
  k2:{body:'dark',furn:'poly',hand:0.24,barrel:0.19,stock:'fold',mag:'straight',sight:'carry',muzzle:'brake'},
  ak47:{body:'steel',furn:'wood',hand:0.2,barrel:0.24,stock:'fixed',mag:'curve',sight:'ak',muzzle:'slant'},
  ak12:{body:'dark',furn:'poly',hand:0.26,barrel:0.18,stock:'skeleton',mag:'curve',sight:'reflex',muzzle:'brake'},
  m4a1:{body:'dark',furn:'poly',hand:0.27,barrel:0.17,stock:'slide',mag:'straight',sight:'reflex',muzzle:'plain'},
  scar:{body:'tan',furn:'tan',hand:0.25,barrel:0.2,stock:'skeleton',mag:'short',sight:'reflex',muzzle:'brake'},
  mp5:{body:'dark',furn:'poly',hand:0.15,barrel:0.07,stock:'slide',mag:'curve',sight:'ak',muzzle:'plain'},
  k14:{body:'dark',furn:'green',hand:0.3,barrel:0.36,stock:'thumb',mag:'short',sight:'scope',muzzle:'long'},
  awm:{body:'dark',furn:'green',hand:0.34,barrel:0.42,stock:'thumb',mag:'short',sight:'scope',muzzle:'brake'},
  m249:{body:'steel',furn:'poly',hand:0.22,barrel:0.3,stock:'fixed',mag:'box',sight:'reflex',muzzle:'long'},
};

function rails(g:THREE.Group,k:Kit,z0:number,z1:number,y:number){for(let z=z0;z>z1;z-=0.022) g.add(rect(k.dark,z-0.012,z,y,y+0.008,0.022));}
function optic(g:THREE.Group,k:Kit,type:Rifle['sight']):number{
  if(type==='scope'){
    g.add(tube(k.dark,-0.13,0.1,0.022,0.105), tube(k.dark,-0.21,-0.13,0.033,0.105,0,0.022), tube(k.dark,0.1,0.15,0.022,0.105,0,0.029), tube(k.lens,-0.212,-0.208,0.029,0.105), tube(k.lens,0.149,0.152,0.025,0.105));
    g.add(rect(k.steel,-0.09,-0.06,0.045,0.09,0.02), rect(k.steel,0.04,0.07,0.045,0.09,0.02), tube(k.steel,-0.012,0.012,0.012,0.135), tube(k.steel,-0.012,0.012,0.012,0.105,0.03));
    return 0.105;
  }
  if(type==='reflex'){
    g.add(rect(k.steel,-0.04,0.05,0.048,0.066,0.046), rect(k.steel,-0.03,-0.012,0.066,0.115,0.006,-0.022), rect(k.steel,-0.03,-0.012,0.066,0.115,0.006,0.022), rect(k.steel,-0.03,-0.012,0.11,0.118,0.05), ball(k.red,0.0014,0,0.09,-0.022));
    return 0.09;
  }
  if(type==='carry'){ // K2 rear drum sight and hooded front post
    g.add(prof(k.steel,[[0.03,0.046],[0.1,0.046],[0.09,0.074],[0.045,0.074]],0.02), rect(k.dark,0.052,0.07,0.072,0.088,0.006,-0.012), rect(k.dark,0.052,0.07,0.072,0.088,0.006,0.012));
    g.add(prof(k.steel,[[-0.44,0.01],[-0.41,0.01],[-0.415,0.075],[-0.43,0.075]],0.012), rect(k.dark,-0.428,-0.422,0.072,0.09,0.004), rect(k.dark,-0.432,-0.416,0.07,0.096,0.004,-0.012), rect(k.dark,-0.432,-0.416,0.07,0.096,0.004,0.012));
    return 0.082;
  }
  g.add(prof(k.steel,[[-0.02,0.045],[0.07,0.045],[0.05,0.07],[0,0.07]],0.022), rect(k.dark,0.01,0.025,0.066,0.078,0.005,-0.008), rect(k.dark,0.01,0.025,0.066,0.078,0.005,0.008));
  g.add(prof(k.steel,[[-0.42,0.01],[-0.39,0.01],[-0.4,0.07],[-0.41,0.07]],0.012), rect(k.dark,-0.408,-0.402,0.068,0.076,0.003));
  return 0.074;
}
function stock(g:THREE.Group,k:Kit,f:THREE.Material,type:Rifle['stock']){
  if(type==='fixed') g.add(prof(f,[[0.14,0.02],[0.43,-0.005],[0.43,-0.11],[0.34,-0.095],[0.17,-0.045],[0.14,-0.035]],0.04), rect(k.dark,0.43,0.445,-0.112,-0.004,0.042));
  else if(type==='thumb') g.add(prof(f,[[0.12,0.01],[0.22,0.02],[0.26,0.045],[0.4,0.045],[0.45,0.03],[0.45,-0.12],[0.38,-0.12],[0.27,-0.06],[0.18,-0.11],[0.14,-0.1],[0.17,-0.04]],0.046), rect(k.poly,0.45,0.475,-0.122,0.032,0.048));
  else if(type==='slide') g.add(tube(k.steel,0.14,0.32,0.016,0.004), prof(f,[[0.25,0.025],[0.4,0.03],[0.4,-0.1],[0.36,-0.1],[0.3,-0.025],[0.25,-0.015]],0.034));
  else if(type==='skeleton') g.add(rect(f,0.14,0.4,0.0,0.028,0.028), prof(f,[[0.16,-0.035],[0.4,-0.085],[0.4,-0.105],[0.14,-0.05]],0.026), rect(f,0.37,0.41,-0.11,0.032,0.04));
  else g.add(rect(f,0.14,0.18,-0.035,0.025,0.036), tube(k.steel,0.18,0.39,0.009,0.012,-0.012), tube(k.steel,0.18,0.39,0.009,-0.05,-0.012), rect(f,0.385,0.41,-0.09,0.032,0.03,-0.012));
}
function magazine(g:THREE.Group,k:Kit,type:Rifle['mag'],m:THREE.Material){
  if(type==='curve') g.add(prof(m,[[-0.085,-0.045],[-0.022,-0.045],[-0.028,-0.11],[-0.045,-0.17],[-0.075,-0.228],[-0.14,-0.205],[-0.11,-0.155],[-0.094,-0.1]],0.03));
  else if(type==='straight') g.add(prof(m,[[-0.085,-0.045],[-0.02,-0.045],[-0.035,-0.205],[-0.105,-0.195]],0.03), rect(k.dark,-0.11,-0.033,-0.218,-0.2,0.034));
  else if(type==='short') g.add(prof(m,[[-0.09,-0.045],[-0.015,-0.045],[-0.022,-0.115],[-0.095,-0.11]],0.032));
  else g.add(rect(k.green,-0.11,0.0,-0.19,-0.052,0.1,-0.03), rect(k.dark,-0.09,-0.02,-0.06,-0.04,0.06), ...[0,1,2,3,4,5].map(i=>tube(k.brass,-0.07,-0.03,0.006,-0.03+i*0.012,-0.04+i*0.006)));
}
function rifle(k:Kit,c:Rifle):Model{
  const g=new THREE.Group(), body=k[c.body], f=k[c.furn], hz=-0.13-c.hand, tip=hz-c.barrel;
  // upper and lower receiver with trigger guard, ejection port and controls
  g.add(prof(body,[[-0.13,-0.005],[-0.13,0.046],[0.12,0.046],[0.145,0.025],[0.145,-0.005]],0.044), prof(body,[[-0.12,-0.005],[0.145,-0.005],[0.14,-0.04],[0.07,-0.05],[-0.01,-0.055],[-0.095,-0.055],[-0.12,-0.035]],0.038));
  g.add(rect(k.dark,-0.06,0.015,0.006,0.028,0.047), rect(k.bright,-0.055,0.005,0.012,0.022,0.048), tube(k.steel,0.02,0.034,0.006,-0.022,0.022), tube(k.steel,-0.09,-0.076,0.005,-0.03,0.022), rect(k.steel,0.07,0.1,0.02,0.032,0.008,0.028));
  g.add(prof(k.dark,[[0,-0.052],[0.085,-0.052],[0.082,-0.09],[0.012,-0.095],[0,-0.085],[0.01,-0.082],[0.07,-0.08],[0.074,-0.06],[0.004,-0.06]],0.012,0,0.002), prof(k.bright,[[0.032,-0.052],[0.042,-0.052],[0.036,-0.078],[0.03,-0.075]],0.006,0,0.001));
  g.add(prof(c.furn==='wood'?f:k.poly,[[0.075,-0.045],[0.128,-0.045],[0.172,-0.155],[0.158,-0.168],[0.118,-0.158],[0.095,-0.085]],0.032));
  // handguard with vents, barrel, gas tube and muzzle device
  g.add(prof(f,[[hz,-0.022],[hz+0.02,-0.034],[-0.13,-0.038],[-0.13,0.034],[hz,0.034]],0.05));
  for(let z=-0.16;z>hz+0.04;z-=0.045) for(const s of [-1,1]) g.add(rect(k.dark,z-0.025,z,-0.004,0.008,0.004,s*0.025));
  if(c.sight==='reflex'||c.sight==='scope') rails(g,k,0.12,hz+0.02,0.044);
  g.add(tube(k.dark,hz,tip,0.01,0.004), tube(k.steel,hz,hz-0.03,0.016,0.004));
  if(c.sight==='ak'||c.sight==='carry') g.add(tube(k.steel,hz,hz-c.barrel*0.55,0.007,0.032), rect(k.steel,hz-c.barrel*0.55-0.02,hz-c.barrel*0.55,0.0,0.04,0.018));
  let end=tip;
  if(c.muzzle==='brake'){g.add(tube(k.steel,tip,tip-0.06,0.017,0.004));for(let i=0;i<3;i++)g.add(rect(k.dark,tip-0.05+i*0.017,tip-0.04+i*0.017,-0.001,0.009,0.037));end=tip-0.06;}
  else if(c.muzzle==='slant'){g.add(prof(k.steel,[[tip,-0.012],[tip-0.035,-0.012],[tip-0.055,0.02],[tip,0.02]],0.028));end=tip-0.05;}
  else if(c.muzzle==='long'){g.add(tube(k.steel,tip,tip-0.09,0.016,0.004,0,0.013));end=tip-0.09;}
  else {g.add(tube(k.steel,tip,tip-0.04,0.013,0.004));end=tip-0.04;}
  stock(g,k,f,c.stock); magazine(g,k,c.mag,c.mag==='curve'&&c.furn==='wood'?k.steel:c.furn==='tan'?k.tan:k.dark);
  const sight=optic(g,k,c.sight);
  if(c.mag==='box'){ // folded bipod and carry handle for the machine gun
    for(const s of [-1,1]) g.add(limb(v(s*0.02,-0.02,hz-0.05),v(s*0.04,-0.05,hz+0.17),0.007,k.steel));
    g.add(limb(v(0.02,0.05,-0.1),v(0.07,0.08,-0.06),0.008,k.steel));
  }
  if(c.stock==='thumb'){ g.add(tube(k.bright,0.02,0.08,0.006,0.012,0.036), ball(k.poly,0.012,0.048,0.012,0.075)); for(const s of [-1,1]) g.add(limb(v(s*0.018,-0.035,hz+0.05),v(s*0.022,-0.038,hz+0.22),0.006,k.steel)); }
  return {group:g,muzzle:v(0,0.004,end),sight,grip:v(0,-0.1,0.12),fore:v(0,-0.04,-0.13-c.hand*0.65)};
}
function p90(k:Kit):Model{
  const g=new THREE.Group();
  g.add(prof(k.poly,[[-0.2,0.02],[-0.2,-0.04],[-0.13,-0.085],[-0.09,-0.05],[-0.04,-0.06],[-0.02,-0.13],[0.03,-0.13],[0.04,-0.06],[0.1,-0.06],[0.13,-0.11],[0.26,-0.1],[0.27,0.02],[0.22,0.035],[-0.18,0.035]],0.056));
  g.add(rect(k.lens,-0.15,0.16,0.035,0.058,0.044), ...Array.from({length:14},(_,i)=>rect(k.brass,-0.14+i*0.021,-0.128+i*0.021,0.041,0.053,0.046)), tube(k.dark,-0.2,-0.27,0.01,-0.005), tube(k.steel,-0.27,-0.31,0.015,-0.005));
  g.add(rect(k.dark,-0.05,0.04,0.058,0.072,0.03), rect(k.dark,-0.03,-0.012,0.072,0.115,0.005,-0.018), rect(k.dark,-0.03,-0.012,0.072,0.115,0.005,0.018), rect(k.dark,-0.03,-0.012,0.11,0.117,0.042), ball(k.red,0.0014,0,0.095,-0.022));
  return {group:g,muzzle:v(0,-0.005,-0.31),sight:0.095,grip:v(0,-0.09,0.01),fore:v(0,-0.075,-0.13)};
}
function shotgun(k:Kit):Model{
  const g=new THREE.Group();
  g.add(prof(k.steel,[[-0.12,-0.04],[-0.12,0.035],[0.1,0.035],[0.14,0.01],[0.13,-0.045]],0.042), tube(k.dark,-0.12,-0.58,0.015,0.016), tube(k.dark,-0.12,-0.48,0.014,-0.018), tube(k.steel,-0.48,-0.5,0.018,-0.018), ball(k.brass,0.005,0,0.035,-0.57));
  g.add(prof(k.wood,[[-0.36,-0.045],[-0.22,-0.045],[-0.22,-0.005],[-0.36,-0.005]],0.052)); for(let i=0;i<6;i++) g.add(rect(k.dark,-0.35+i*0.022,-0.34+i*0.022,-0.035,-0.012,0.055));
  g.add(prof(k.wood,[[0.12,-0.005],[0.2,-0.02],[0.42,-0.04],[0.43,-0.14],[0.36,-0.13],[0.2,-0.085],[0.16,-0.1],[0.11,-0.095],[0.11,-0.045]],0.038), rect(k.poly,0.43,0.45,-0.142,-0.038,0.042));
  g.add(prof(k.dark,[[0,-0.045],[0.08,-0.045],[0.075,-0.085],[0.01,-0.088],[0.012,-0.075],[0.066,-0.072],[0.07,-0.052]],0.012,0,0.002), rect(k.dark,-0.04,0.03,-0.012,0.018,0.045));
  return {group:g,muzzle:v(0,0.016,-0.59),sight:0.042,grip:v(0,-0.08,0.14),fore:v(0,-0.045,-0.29)};
}
function rpg(k:Kit):Model{
  const g=new THREE.Group();
  g.add(tube(k.green,-0.32,0.32,0.042,0.02), tube(k.wood,-0.04,0.2,0.05,0.02), tube(k.steel,0.32,0.45,0.042,0.02,0,0.075), tube(k.dark,0.45,0.46,0.076,0.02), tube(k.steel,-0.34,-0.3,0.048,0.02));
  // warhead
  g.add(tube(k.green,-0.34,-0.46,0.03,0.02,0,0.028), tube(k.green,-0.46,-0.52,0.065,0.02,0,0.03), tube(k.green,-0.52,-0.62,0.065,0.02), tube(k.green,-0.62,-0.72,0.012,0.02,0,0.065), tube(k.brass,-0.72,-0.74,0.012,0.02));
  for(const z of [-0.1,0.08]) g.add(prof(k.wood,[[z,-0.02],[z+0.045,-0.02],[z+0.075,-0.14],[z+0.04,-0.145]],0.03));
  g.add(rect(k.dark,-0.03,0.03,0.06,0.075,0.02,-0.04), tube(k.dark,-0.06,0.06,0.018,0.095,-0.05), tube(k.lens,-0.061,-0.059,0.015,0.095,-0.05));
  return {group:g,muzzle:v(0,0.02,-0.74),sight:0.095,grip:v(0,-0.09,-0.05),fore:v(0,-0.09,0.12)};
}
function pistol(k:Kit,id:string):Model{
  const g=new THREE.Group();
  if(id==='revolver'){
    g.add(prof(k.bright,[[-0.02,-0.03],[-0.02,0.035],[0.07,0.035],[0.1,0],[0.085,-0.035]],0.026), tube(k.bright,-0.02,0.045,0.028,0.002), tube(k.bright,-0.02,-0.19,0.011,0.02), rect(k.bright,-0.19,-0.02,0.0,0.014,0.012), rect(k.dark,-0.185,-0.165,0.03,0.047,0.005), prof(k.dark,[[0.08,0.03],[0.105,0.045],[0.1,0.015]],0.01));
    for(let i=0;i<6;i++){const a=i/6*Math.PI*2; g.add(tube(k.dark,-0.021,0.046,0.006,0.002+Math.sin(a)*0.019,Math.cos(a)*0.019));}
    g.add(prof(k.wood,[[0.065,-0.03],[0.105,-0.015],[0.14,-0.125],[0.085,-0.135]],0.032));
  } else {
    const big=id==='deagle', body=big?k.bright:k.dark, frame=id==='glock'?k.poly:body, len=big?0.2:0.15, h=big?0.04:0.03;
    g.add(prof(body,[[-len+0.08,0.0],[-len+0.08,h],[0.085,h],[0.09,0.0]],big?0.032:0.027), rect(frame,-len+0.085,0.085,-0.022,0.0,big?0.028:0.024), tube(k.dark,-len+0.08,-len+0.06,0.008,h*0.55));
    for(let i=0;i<6;i++) g.add(rect(k.dark,0.04+i*0.007,0.043+i*0.007,0.006,h-0.004,big?0.034:0.029));
    g.add(rect(k.dark,-0.02,0.035,h*0.4,h-0.003,big?0.034:0.029), rect(k.dark,-len+0.09,-len+0.1,h,h+0.008,0.004), rect(k.dark,0.07,0.082,h,h+0.008,0.005,-0.007), rect(k.dark,0.07,0.082,h,h+0.008,0.005,0.007));
    g.add(prof(frame,[[0.035,-0.02],[0.088,-0.02],[0.12,-0.125],[0.068,-0.135]],0.027), prof(k.poly,[[0.055,-0.04],[0.082,-0.04],[0.104,-0.11],[0.077,-0.115]],0.031));
    if(id==='glock') g.add(rect(k.dark,0.078,0.11,-0.17,-0.128,0.024));
  }
  g.add(prof(k.dark,[[-0.01,-0.022],[0.04,-0.022],[0.042,-0.058],[0.005,-0.06],[0.008,-0.052],[0.034,-0.05],[0.033,-0.028]],0.008,0,0.001));
  const tip=id==='deagle'?-0.14:id==='revolver'?-0.19:-0.09;
  return {group:g,muzzle:v(0,0.018,tip),sight:id==='revolver'?0.046:id==='deagle'?0.047:0.037,grip:v(0,-0.075,0.075),fore:null};
}
function melee(k:Kit,id:string):Model{
  const g=new THREE.Group();
  if(id==='katana'){
    g.add(prof(k.bright,[[-0.08,-0.012],[-0.5,0.012],[-0.72,0.072],[-0.66,0.07],[-0.45,0.04],[-0.08,0.02]],0.007,0,0.0025), tube(k.dark,-0.08,-0.065,0.035,0.002), tube(k.poly,-0.065,0.17,0.016,0.0));
    for(let i=0;i<8;i++) g.add(tube(k.dark,-0.05+i*0.028,-0.04+i*0.028,0.0175,0));
  } else if(id==='axe'){
    g.add(prof(k.wood,[[-0.3,-0.014],[0.12,-0.022],[0.14,0.004],[-0.3,0.016]],0.022), prof(k.steel,[[-0.3,-0.03],[-0.24,-0.02],[-0.235,0.03],[-0.19,0.11],[-0.33,0.125],[-0.34,0.03],[-0.34,-0.02]],0.016,0,0.006));
  } else {
    g.add(prof(k.steel,[[-0.035,-0.018],[-0.21,-0.018],[-0.265,0.012],[-0.2,0.012],[-0.19,0.022],[-0.035,0.022]],0.006,0,0.0025), rect(k.dark,-0.04,-0.022,-0.032,0.032,0.022), prof(k.poly,[[-0.022,-0.018],[0.09,-0.022],[0.1,0.016],[-0.022,0.018]],0.026), rect(k.dark,0.09,0.108,-0.022,0.018,0.028));
    for(let i=0;i<4;i++) g.add(rect(k.dark,-0.008+i*0.024,0.004+i*0.024,-0.022,0.019,0.028));
  }
  return {group:g,muzzle:v(0,0,-0.3),sight:0,grip:v(0,0,0.04),fore:null};
}
function throwable(k:Kit,id:string):Model{
  const g=new THREE.Group();
  if(id==='c4'){
    g.add(rect(k.tan,-0.08,0.08,-0.03,0.03,0.11), rect(k.dark,-0.05,0.04,0.03,0.045,0.07), rect(k.lens,-0.04,0.005,0.045,0.047,0.05), ball(k.red,0.006,0.02,0.05,0.025), rect(k.poly,-0.082,0.082,-0.033,0.033,0.014,-0.03), rect(k.poly,-0.082,0.082,-0.033,0.033,0.014,0.03), limb(v(-0.02,0.045,0.03),v(-0.05,0.035,-0.06),0.0035,k.red));
  } else if(id==='frag'){
    const b=ball(k.green,0.042,0,0,0); b.scale.y=1.18; g.add(b);
    g.add(rect(k.steel,-0.014,0.014,0.045,0.066,0.028), prof(k.steel,[[-0.008,0.066],[0.03,0.055],[0.052,-0.01],[0.04,-0.012],[0.022,0.045],[-0.008,0.054]],0.014,0,0.002));
    const ring=new THREE.Mesh(new THREE.TorusGeometry(0.016,0.0028,8,20),k.bright); ring.position.set(0.024,0.062,0); g.add(ring);
  } else {
    const c=new THREE.Mesh(new THREE.CylinderGeometry(0.033,0.033,0.11,24),id==='smoke'?k.green:k.steel); g.add(c);
    const band=new THREE.Mesh(new THREE.CylinderGeometry(0.0335,0.0335,0.014,24),id==='smoke'?k.bright:k.brass); band.position.y=0.025; g.add(band);
    g.add(rect(k.dark,-0.014,0.014,0.055,0.075,0.028), prof(k.steel,[[-0.008,0.075],[0.035,0.062],[0.048,0],[0.038,0],[0.025,0.055],[-0.008,0.065]],0.014,0,0.002));
  }
  return {group:g,muzzle:v(0,0,-0.1),sight:0,grip:v(0,-0.01,0.02),fore:null};
}
const protos=new Map<string,Model>();
export function weaponModel(r:Renderer,id:string,view:boolean):Model{
  const key=id+(view?'|v':''); let m=protos.get(key);
  if(!m){
    const k=kit(r,view), w=WEAPONS[id]??WEAPONS.knife;
    m=RIFLES[id]?rifle(k,RIFLES[id]):id==='p90'?p90(k):id==='m870'?shotgun(k):id==='rpg'?rpg(k):w.slot===1?pistol(k,id):w.slot===2?melee(k,id):throwable(k,id);
    mergeByMaterial(m.group); protos.set(key,m);
  }
  return {...m,group:m.group.clone()};
}

export interface ViewModel{root:THREE.Group;weapon:THREE.Group;muzzle:THREE.Vector3;sight:number;}
const views=new Map<string,ViewModel>();
export function viewModel(r:Renderer,id:string):ViewModel{
  let got=views.get(id); if(got) return got;
  const model=weaponModel(r,id,true), k=kit(r,true), root=new THREE.Group(), weapon=model.group;
  const sleeve=r.material('wall',{view:true,color:0x2c3022}), glove=r.material('poly',{view:true,color:0x2a2620}), skin=r.material(null,{color:0x8a5a42,rough:0.55,view:true});
  const hand=(at:THREE.Vector3,from:THREE.Vector3,side:number)=>{
    const g=new THREE.Group(); const wrist=at.clone().lerp(from,0.16);
    g.add(limb(from,wrist,0.042,sleeve), limb(wrist,at,0.024,skin), limb(at.clone().add(v(0,-0.01,0.028)),at.clone().add(v(0,0,-0.022)),0.031,glove));
    for(let i=0;i<4;i++){const z=at.z-0.032+i*0.02; const a=v(at.x+side*0.028,at.y-0.006,z), b=v(at.x+side*0.008,at.y-0.034,z-0.004), c=v(at.x-side*0.02,at.y-0.03,z-0.006); g.add(limb(a,b,0.0095,glove), limb(b,c,0.0088,glove));}
    g.add(limb(v(at.x+side*0.02,at.y+0.012,at.z+0.018),v(at.x-side*0.022,at.y+0.018,at.z-0.02),0.011,glove));
    return g;
  };
  const off=v(0,0,0);
  weapon.add(hand(model.grip.clone().add(v(0.006,0,0)),model.grip.clone().add(v(0.16,-0.2,0.4)),1));
  if(model.fore) weapon.add(hand(model.fore.clone().add(off),model.fore.clone().add(v(-0.26,-0.24,0.45)),-1));
  else if(WEAPONS[id].slot===1) weapon.add(hand(model.grip.clone().add(v(-0.018,-0.022,-0.004)),model.grip.clone().add(v(-0.22,-0.2,0.38)),-1));
  void k; root.add(weapon); mergeByMaterial(root);
  views.set(id,got={root,weapon,muzzle:model.muzzle,sight:model.sight});
  return got;
}

export interface Avatar{root:THREE.Group;legs:THREE.Group[];knees:THREE.Group[];torso:THREE.Group;gun:THREE.Group;weapon:string;phase:number;fall:number;}
const suits=new Map<number,M[]>();
function suit(r:Renderer,team:number){
  let k=suits.get(team); if(k) return k;
  const col=team===0?0x2568c8:0xc4531d;
  suits.set(team,k=[r.material('wall',{color:0x2e3128}),r.material('poly',{color:0x23271f}),r.material(null,{color:col,rough:0.45,emissive:team===0?[0.02,0.12,0.45]:[0.45,0.12,0.02]}),
    r.material(null,{color:0x8a5a42,rough:0.55}),r.material('poly',{color:0x161410}),r.material(null,{color:0x20262b,rough:0.06,metal:0.9})]);
  return k;
}
export function avatar(r:Renderer,team:number):Avatar{
  const [cloth,vest,accent,skin,boot,visor]=suit(r,team);
  const box=(w:number,h:number,d:number,m:M,x=0,y=0,z=0)=>{const o=prof(m,[[-d/2,-h/2],[d/2,-h/2],[d/2,h/2],[-d/2,h/2]],w,x,Math.min(w,h,d)*0.22);o.position.set(x,y,z);return o;};
  const root=new THREE.Group(), torso=new THREE.Group(), gun=new THREE.Group(), legs:THREE.Group[]=[], knees:THREE.Group[]=[];
  for(const s of [-1,1]){
    const leg=new THREE.Group(); leg.position.set(s*0.11,0.92,0); const knee=new THREE.Group(); knee.position.y=-0.43;
    leg.add(limb(v(0,0,0),v(0,-0.43,0),0.085,cloth), box(0.12,0.11,0.05,vest,0,-0.43,-0.075), box(0.07,0.14,0.11,vest,s*0.075,-0.18,0));
    knee.add(limb(v(0,0,0),v(0,-0.4,0),0.068,cloth), box(0.13,0.11,0.27,boot,0,-0.435,-0.045)); leg.add(knee); legs.push(leg); knees.push(knee); root.add(leg);
  }
  torso.position.y=0.92;
  torso.add(limb(v(0,0.02,0),v(0,0.42,0),0.17,cloth), box(0.4,0.38,0.29,vest,0,0.3,0), box(0.36,0.08,0.26,boot,0,0.04,0));
  for(const x of [-0.11,0,0.11]) torso.add(box(0.09,0.14,0.07,vest,x,0.17,-0.17));
  torso.add(box(0.3,0.34,0.14,vest,0,0.3,0.21), box(0.16,0.045,0.02,accent,0,0.43,-0.157), box(0.2,0.05,0.02,accent,0,0.42,0.287));
  const helmet=new THREE.Mesh(new THREE.SphereGeometry(0.14,28,18,0,Math.PI*2,0,Math.PI*0.6),vest); helmet.position.set(0,0.72,0.005);
  const band=new THREE.Mesh(new THREE.TorusGeometry(0.135,0.014,8,32).rotateX(Math.PI/2),accent); band.position.set(0,0.735,0.005);
  torso.add(ball(skin,0.115,0,0.69,0),helmet,band,box(0.17,0.055,0.06,visor,0,0.7,-0.1), limb(v(0,0.52,0),v(0,0.62,0),0.05,skin));
  for(const s of [-1,1]){
    const shoulder=v(s*0.22,0.45,0), elbow=v(s*0.25,0.2,-0.02), hand=s>0?v(0.08,0.27,-0.2):v(-0.01,0.3,-0.45);
    torso.add(limb(shoulder,elbow,0.065,cloth), limb(elbow,hand,0.052,cloth), limb(hand,hand.clone().add(v(0,0,-0.04)),0.04,boot), box(0.11,0.09,0.12,accent,s*0.24,0.43,0));
  }
  mergeByMaterial(torso); legs.forEach(l=>mergeByMaterial(l));
  gun.position.set(0.07,0.34,-0.3); torso.add(gun); root.add(torso);
  return {root,legs,knees,torso,gun,weapon:'',phase:0,fall:0};
}
export function setWeapon(r:Renderer,a:Avatar,id:string,layer=0){
  if(a.weapon===id) return; a.weapon=id; a.gun.clear(); a.gun.add(weaponModel(r,id,false).group);
  a.root.traverse(o=>o.layers.set(layer));
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Renderer } from './renderer.ts';

type M=THREE.Material;
const box=(w:number,h:number,d:number,m:M,x=0,y=0,z=0,r=Math.min(w,h,d)*0.2)=>{
  // bevelled box: extruded rounded rectangle reads far better than hard edges up close
  const s=new THREE.Shape(), a=w/2-r, b=h/2-r;
  s.absarc(a,b,r,0,Math.PI/2,false); s.absarc(-a,b,r,Math.PI/2,Math.PI,false); s.absarc(-a,-b,r,Math.PI,Math.PI*1.5,false); s.absarc(a,-b,r,Math.PI*1.5,Math.PI*2,false);
  const g=new THREE.ExtrudeGeometry(s,{depth:Math.max(0.001,d-r),bevelEnabled:true,bevelSize:r*0.4,bevelThickness:r*0.5,bevelSegments:2,curveSegments:4});
  g.translate(0,0,-(d-r)/2);
  const mesh=new THREE.Mesh(g,m); mesh.position.set(x,y,z); return mesh;
};
const cyl=(r:number,len:number,m:M,x=0,y=0,z=0,seg=18)=>{const mesh=new THREE.Mesh(new THREE.CylinderGeometry(r,r,len,seg).rotateX(Math.PI/2),m);mesh.position.set(x,y,z);return mesh;};
/** capsule stretched between two points */
function limb(a:THREE.Vector3,b:THREE.Vector3,r:number,m:M){
  const d=b.clone().sub(a); const mesh=new THREE.Mesh(new THREE.CapsuleGeometry(r,d.length(),6,14),m);
  mesh.position.copy(a).addScaledVector(d,0.5); mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize()); return mesh;
}
const v=(x:number,y:number,z:number)=>new THREE.Vector3(x,y,z);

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
const gunKits=new Map<boolean,M[]>();
export function rifle(r:Renderer,view:boolean){
  let k=gunKits.get(view);
  if(!k) gunKits.set(view,k=[r.material(null,{color:0x34363a,rough:0.34,metal:0.85,view}),r.material(null,{color:0x1a1b1c,rough:0.55,view}),r.material(null,{color:0x6e5c3f,rough:0.6,view}),r.material(null,{color:0x100000,emissive:[14,0.5,0.2],view})]);
  const [gun,poly,tan,red]=k;
  const g=new THREE.Group();
  g.add(box(0.058,0.09,0.34,gun,0,0,0), box(0.05,0.045,0.3,poly,0,-0.055,0.02), box(0.062,0.072,0.27,tan,0,-0.004,-0.3));
  for(let i=0;i<8;i++) g.add(box(0.066,0.012,0.012,poly,0,0.006,-0.19-i*0.03), box(0.026,0.012,0.016,gun,0,0.052,0.13-i*0.036));
  g.add(cyl(0.012,0.2,gun,0,0.008,-0.52), cyl(0.019,0.07,gun,0,0.008,-0.64), cyl(0.008,0.3,gun,0,0.038,-0.3));
  const mag=box(0.034,0.17,0.075,poly,0,-0.15,-0.05); mag.rotation.x=0.18; g.add(mag);
  const grip=box(0.036,0.11,0.052,poly,0,-0.11,0.12); grip.rotation.x=-0.32; g.add(grip);
  g.add(box(0.044,0.05,0.14,poly,0,-0.012,0.24), box(0.05,0.13,0.06,poly,0,-0.045,0.33));
  // open reflex sight
  g.add(box(0.05,0.018,0.085,gun,0,0.068,0), box(0.007,0.05,0.02,gun,-0.024,0.1,-0.02), box(0.007,0.05,0.02,gun,0.024,0.1,-0.02), box(0.055,0.007,0.02,gun,0,0.127,-0.02));
  const dot=new THREE.Mesh(new THREE.SphereGeometry(0.0016,8,8),red); dot.position.set(0,0.102,-0.02); g.add(dot);
  return g;
}

export function viewModel(r:Renderer){
  const root=new THREE.Group(), weapon=rifle(r,true);
  const sleeve=r.material('wall',{view:true}); (sleeve as THREE.ShaderMaterial).uniforms.tint.value.set(0.17,0.19,0.13);
  const glove=r.material(null,{color:0x26231f,rough:0.7,view:true}), skin=r.material(null,{color:0x8a5a42,rough:0.55,view:true});
  const hand=(at:THREE.Vector3,from:THREE.Vector3,side:number)=>{
    const g=new THREE.Group(); const wrist=at.clone().lerp(from,0.14);
    g.add(limb(from,wrist,0.043,sleeve), limb(wrist,at,0.026,skin));
    g.add(limb(at.clone().add(v(0,-0.012,0.03)),at.clone().add(v(0,0,-0.025)),0.033,glove));
    for(let i=0;i<4;i++){const z=at.z-0.035+i*0.022; g.add(limb(v(at.x+side*0.03,at.y-0.01,z),v(at.x-side*0.012,at.y-0.038,z),0.0105,glove));}
    g.add(limb(v(at.x+side*0.018,at.y+0.016,at.z+0.02),v(at.x-side*0.022,at.y+0.02,at.z-0.02),0.012,glove));
    return g;
  };
  weapon.add(hand(v(0.008,-0.1,0.125),v(0.17,-0.3,0.52),1), hand(v(-0.012,-0.058,-0.29),v(-0.27,-0.29,0.2),-1));
  root.add(weapon); mergeByMaterial(root);
  return {root,weapon,muzzle:v(0,0.008,-0.69)};
}

export interface Avatar{root:THREE.Group;legs:THREE.Group[];knees:THREE.Group[];torso:THREE.Group;phase:number;fall:number;}
const kits=new Map<number,M[]>();
function kit(r:Renderer,team:number){
  let k=kits.get(team); if(k) return k;
  const col=team===0?0x2568c8:0xc4531d;
  const cloth=r.material('wall'); cloth.uniforms.tint.value.set(0.16,0.17,0.15);
  const vest=r.material(null,{color:0x1f221f,rough:0.75}), accent=r.material(null,{color:col,rough:0.45,emissive:team===0?[0.02,0.12,0.45]:[0.45,0.12,0.02]});
  const skin=r.material(null,{color:0x8a5a42,rough:0.55}), boot=r.material(null,{color:0x14120f,rough:0.5}), visor=r.material(null,{color:0x20262b,rough:0.06,metal:0.9});
  kits.set(team,k=[cloth,vest,accent,skin,boot,visor]); return k;
}
export function avatar(r:Renderer,team:number):Avatar{
  const [cloth,vest,accent,skin,boot,visor]=kit(r,team);
  const root=new THREE.Group(), torso=new THREE.Group(), legs:THREE.Group[]=[], knees:THREE.Group[]=[];
  for(const s of [-1,1]){
    const leg=new THREE.Group(); leg.position.set(s*0.11,0.92,0);
    const knee=new THREE.Group(); knee.position.y=-0.43;
    leg.add(limb(v(0,0,0),v(0,-0.43,0),0.085,cloth), box(0.12,0.11,0.05,vest,0,-0.43,-0.075));
    knee.add(limb(v(0,0,0),v(0,-0.4,0),0.068,cloth), box(0.13,0.11,0.27,boot,0,-0.435,-0.045));
    leg.add(knee); legs.push(leg); knees.push(knee); root.add(leg);
  }
  torso.position.y=0.92;
  torso.add(limb(v(0,0.02,0),v(0,0.42,0),0.17,cloth), box(0.4,0.38,0.29,vest,0,0.3,0), box(0.36,0.08,0.26,boot,0,0.04,0));
  for(const x of [-0.11,0,0.11]) torso.add(box(0.09,0.14,0.07,vest,x,0.17,-0.17));
  torso.add(box(0.3,0.34,0.14,vest,0,0.3,0.21), box(0.16,0.045,0.02,accent,0,0.43,-0.157), box(0.2,0.05,0.02,accent,0,0.42,0.287));
  const head=new THREE.Mesh(new THREE.SphereGeometry(0.115,24,18),skin); head.position.set(0,0.69,0);
  const helmet=new THREE.Mesh(new THREE.SphereGeometry(0.14,28,18,0,Math.PI*2,0,Math.PI*0.6),vest); helmet.position.set(0,0.72,0.005);
  const band=new THREE.Mesh(new THREE.TorusGeometry(0.135,0.014,8,32).rotateX(Math.PI/2),accent); band.position.set(0,0.735,0.005);
  torso.add(head,helmet,band,box(0.17,0.055,0.06,visor,0,0.7,-0.1), limb(v(0,0.52,0),v(0,0.62,0),0.05,skin));
  for(const s of [-1,1]){
    const shoulder=v(s*0.22,0.45,0), elbow=v(s*0.25,0.2,-0.02), hand=s>0?v(0.08,0.27,-0.24):v(-0.02,0.3,-0.45);
    torso.add(limb(shoulder,elbow,0.065,cloth), limb(elbow,hand,0.052,cloth), limb(hand,hand.clone().add(v(0,0,-0.04)),0.04,boot), box(0.11,0.09,0.12,accent,s*0.24,0.43,0,0.02));
  }
  const gun=rifle(r,false); gun.position.set(0.07,0.34,-0.3); torso.add(gun);
  root.add(torso); mergeByMaterial(root);
  return {root,legs,knees,torso,phase:0,fall:0};
}

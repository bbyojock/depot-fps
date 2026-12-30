/** Lightmap chart layout, shared by the bake exporter and the renderer so UVs always agree. */
import { boxes, lamps } from './map.ts';
import type { V3, Mat } from './map.ts';
export const ATLAS = 1536, DENSITY = 13;
export interface Face { mat:Mat; o:V3; u:V3; v:V3; n:V3; lu:number; lv:number; x:number; y:number; w:number; h:number; }
export function buildFaces():Face[]{
  const faces:Face[]=[];
  for(const b of boxes){
    const [x0,y0,z0]=b.min,[x1,y1,z1]=b.max, dx=x1-x0,dy=y1-y0,dz=z1-z0;
    const defs:[V3,V3,V3,V3,number,number][]=[
      [[x1,y0,z1],[0,0,-dz],[0,dy,0],[1,0,0],dz,dy], [[x0,y0,z0],[0,0,dz],[0,dy,0],[-1,0,0],dz,dy],
      [[x0,y1,z1],[dx,0,0],[0,0,-dz],[0,1,0],dx,dz], [[x0,y0,z0],[dx,0,0],[0,0,dz],[0,-1,0],dx,dz],
      [[x0,y0,z1],[dx,0,0],[0,dy,0],[0,0,1],dx,dy], [[x1,y0,z0],[-dx,0,0],[0,dy,0],[0,0,-1],dx,dy]];
    for(const [o,u,v,n,lu,lv] of defs){
      const c:V3=[o[0]+(u[0]+v[0])/2+n[0]*0.02,o[1]+(u[1]+v[1])/2+n[1]*0.02,o[2]+(u[2]+v[2])/2+n[2]*0.02];
      if(Math.abs(c[0])>20.01||c[1]<-0.01||c[1]>7.01||Math.abs(c[2])>14.51) continue; // never visible from inside
      faces.push({mat:b.mat,o,u,v,n,lu,lv,x:0,y:0,w:Math.max(2,Math.ceil(lu*DENSITY)),h:Math.max(2,Math.ceil(lv*DENSITY))});
    }
  }
  // shelf packing with 2 px gutters
  let x=2,y=2,row=0;
  for(const f of [...faces].sort((a,b)=>b.h-a.h)){
    if(x+f.w+2>ATLAS){x=2;y+=row+4;row=0;}
    if(y+f.h+2>ATLAS) throw new Error('lightmap atlas overflow');
    f.x=x;f.y=y;x+=f.w+4;row=Math.max(row,f.h);
  }
  return faces;
}
export const PROBE = { n:[21,6,15] as V3, min:[-19.4,0.25,-13.4] as V3, max:[19.4,6.4,13.4] as V3 };
export { lamps };

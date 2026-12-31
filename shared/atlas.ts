/** Lightmap chart layout, shared by the bake exporter and the renderer so UVs always agree. */
import type { GameMap, V3, Mat } from './map.ts';
export const ATLAS = 1024;
export interface Face { mat:Mat; ground:boolean; o:V3; u:V3; v:V3; n:V3; lu:number; lv:number; x:number; y:number; w:number; h:number; }
function raw(m:GameMap):Face[]{
  const faces:Face[]=[];
  m.boxes.forEach((b,index)=>{
    const [x0,y0,z0]=b.min,[x1,y1,z1]=b.max, dx=x1-x0,dy=y1-y0,dz=z1-z0;
    const defs:[V3,V3,V3,V3,number,number][]=[
      [[x1,y0,z1],[0,0,-dz],[0,dy,0],[1,0,0],dz,dy], [[x0,y0,z0],[0,0,dz],[0,dy,0],[-1,0,0],dz,dy],
      [[x0,y1,z1],[dx,0,0],[0,0,-dz],[0,1,0],dx,dz], [[x0,y0,z0],[dx,0,0],[0,0,dz],[0,-1,0],dx,dz],
      [[x0,y0,z1],[dx,0,0],[0,dy,0],[0,0,1],dx,dy], [[x1,y0,z0],[-dx,0,0],[0,dy,0],[0,0,-1],dx,dy]];
    for(const [o,u,v,n,lu,lv] of defs){
      const c:V3=[o[0]+(u[0]+v[0])/2+n[0]*0.02,o[1]+(u[1]+v[1])/2+n[1]*0.02,o[2]+(u[2]+v[2])/2+n[2]*0.02];
      if(Math.abs(c[0])>m.X+0.01||c[1]<-0.01||c[1]>(m.indoor?m.H:m.H+1)+0.01||Math.abs(c[2])>m.Z+0.51) continue;
      faces.push({mat:b.mat,ground:index===0,o,u,v,n,lu,lv,x:0,y:0,w:0,h:0});
    }
  });
  return faces;
}
function pack(faces:Face[],density:number){
  for(const f of faces){f.w=Math.max(2,Math.min(ATLAS-4,Math.ceil(f.lu*density)));f.h=Math.max(2,Math.ceil(f.lv*density));}
  let x=2,y=2,row=0;
  for(const f of [...faces].sort((a,b)=>b.h-a.h)){
    if(x+f.w+2>ATLAS){x=2;y+=row+4;row=0;}
    if(y+f.h+2>ATLAS) return false;
    f.x=x;f.y=y;x+=f.w+4;row=Math.max(row,f.h);
  }
  return true;
}
export function buildFaces(m:GameMap):Face[]{
  const f=raw(m); let d=13; while(!pack(f,d)) d*=0.94; return f;
}
export function probeGrid(m:GameMap){
  const top=Math.min(m.H-0.4,6.4);
  return { n:[Math.round(m.X)+1,5,Math.round(m.Z)+1] as V3, min:[-m.X+0.6,0.25,-m.Z+0.6] as V3, max:[m.X-0.6,top,m.Z-0.6] as V3 };
}

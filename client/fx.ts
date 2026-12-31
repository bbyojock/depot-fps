import * as THREE from 'three';
/** soft billboard puffs for smoke, fire and dust; only touches the colour target */
const vert=`out vec2 vUv; void main(){ vUv=uv; vec4 c=modelViewMatrix*vec4(0.,0.,0.,1.); vec2 s=vec2(length(modelMatrix[0].xyz),length(modelMatrix[1].xyz)); c.xy+=position.xy*s; gl_Position=projectionMatrix*c; }`;
const frag=`in vec2 vUv; uniform vec3 color; uniform float alpha,seed;
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; layout(location=2) out vec4 o2;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
void main(){ vec2 d=vUv-.5; float r=length(d)*2.; float k=n(vUv*4.+seed)*.65+n(vUv*9.+seed)*.35;
  float a=smoothstep(1.,.25,r+(k-.5)*.7)*alpha; if(a<.004) discard; o0=vec4(color*(.75+.5*k+d.y*.5),a); o1=vec4(0); o2=vec4(0); }`;
const geo=new THREE.PlaneGeometry(1,1);
export interface Puff{m:THREE.Mesh<THREE.PlaneGeometry,THREE.ShaderMaterial>;t:number;life:number;v:THREE.Vector3;s0:number;s1:number;a:number;}
export class Puffs{
  private list:Puff[]=[]; private root:THREE.Object3D;
  constructor(root:THREE.Object3D){this.root=root;}
  add(p:THREE.Vector3,color:[number,number,number],life:number,s0:number,s1:number,alpha:number,v=new THREE.Vector3(),additive=false){
    const mat=new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,vertexShader:vert,fragmentShader:frag,transparent:true,depthWrite:false,blending:additive?THREE.AdditiveBlending:THREE.NormalBlending,
      uniforms:{color:{value:new THREE.Vector3(...color)},alpha:{value:0},seed:{value:Math.random()*50}}});
    const m=new THREE.Mesh(geo,mat); m.position.copy(p); m.frustumCulled=false; m.userData.noShadow=true; this.root.add(m);
    this.list.push({m,t:0,life,v,s0,s1,a:alpha});
  }
  update(dt:number){
    for(let i=this.list.length-1;i>=0;i--){
      const p=this.list[i]; p.t+=dt; const k=p.t/p.life;
      if(k>=1){this.root.remove(p.m);p.m.material.dispose();this.list.splice(i,1);continue;}
      p.v.multiplyScalar(Math.exp(-dt*1.6)); p.m.position.addScaledVector(p.v,dt);
      p.m.scale.setScalar(p.s0+(p.s1-p.s0)*Math.sqrt(k)); p.m.material.uniforms.alpha.value=p.a*Math.min(1,p.t*6)*Math.min(1,(1-k)*3);
    }
  }
  clear(){for(const p of this.list){this.root.remove(p.m);p.m.material.dispose();}this.list=[];}
}

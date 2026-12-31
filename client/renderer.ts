import * as THREE from 'three';
import * as S from './shaders.ts';
import { getMap } from '../shared/map.ts';
import type { GameMap } from '../shared/map.ts';
import { buildFaces, probeGrid, ATLAS } from '../shared/atlas.ts';
import { mergeByMaterial } from './models.ts';

export type Quality='low'|'medium'|'high'|'ultra';
export const QUALITY={
  low:   {scale:0.7, samples:0, shadow:2048, taps:4,  parallax:0,  ao:false, ssr:false, vol:false, planar:0,    bloom:true,  steps:0},
  medium:{scale:0.85,samples:2, shadow:2048, taps:8,  parallax:0,  ao:true,  ssr:false, vol:true,  planar:0.35, bloom:true,  steps:16},
  high:  {scale:1,   samples:4, shadow:4096, taps:12, parallax:10, ao:true,  ssr:true,  vol:true,  planar:0.5,  bloom:true,  steps:28},
  ultra: {scale:1.25,samples:4, shadow:4096, taps:16, parallax:20, ao:true,  ssr:true,  vol:true,  planar:0.75, bloom:true,  steps:40},
};
export type Mat=string;
const TILE:Record<string,number>={floor:4,wall:3.2,brick:2,metal:2.4,rust:1.6,wood:1,contRed:2.4,contBlue:2.4,contGreen:2.4,hazard:0.7,roof:2,sand:5,snow:4,asphalt:4,stone:2.6,gun:0.3,poly:0.12,grain:0.35};
const TEXSET:Record<string,string>={floor:'floor',wall:'wall',brick:'brick',metal:'metal',rust:'rust',wood:'wood',contRed:'metal',contBlue:'metal',contGreen:'metal',hazard:'hazard',roof:'roof',sand:'sand',snow:'snow',asphalt:'asphalt',stone:'stone',gun:'gun',poly:'poly',grain:'grain'};
const TINT:Record<string,[number,number,number]>={contRed:[0.62,0.09,0.06],contBlue:[0.07,0.21,0.47],contGreen:[0.11,0.33,0.2],metal:[0.4,0.42,0.44]};
const BUMP:Record<string,number>={brick:0.014,metal:0.02,contRed:0.02,contBlue:0.02,contGreen:0.02,wood:0.016,floor:0.004,wall:0.004,roof:0.02,sand:0.01,stone:0.014};
const MODEL_SETS=['gun','poly','grain'];

async function bin(url:string){const r=await fetch(url);if(!r.ok)throw new Error('missing '+url);return new Uint8Array(await r.arrayBuffer());}
function decodeRGBE(src:Uint8Array){
  const out=new Uint16Array(src.length), h=THREE.DataUtils.toHalfFloat, pow=new Float32Array(256);
  for(let e=0;e<256;e++) pow[e]=Math.pow(2,e-136);
  for(let i=0;i<src.length;i+=4){const f=src[i+3]?pow[src[i+3]]:0;out[i]=h(src[i]*f);out[i+1]=h(src[i+1]*f);out[i+2]=h(src[i+2]*f);out[i+3]=h(1);}
  return out;
}

export class Renderer {
  gl:THREE.WebGLRenderer; scene=new THREE.Scene(); camera=new THREE.PerspectiveCamera(78,1,0.05,120);
  quality:Quality; dynScale=1; damage=0; flash=new THREE.Vector4(); private time=0; private resetExposure=true;
  private sunCam=new THREE.OrthographicCamera(-38,38,36,-36,1,120);
  private shadowStatic!:THREE.WebGLRenderTarget; private shadowDynamic!:THREE.WebGLRenderTarget;
  private main!:THREE.WebGLRenderTarget; private half:Record<string,THREE.WebGLRenderTarget>={}; private bloom:THREE.WebGLRenderTarget[]=[]; private bloomUp:THREE.WebGLRenderTarget[]=[];
  private composite!:THREE.WebGLRenderTarget; private lum!:THREE.WebGLRenderTarget; private adapt!:THREE.WebGLRenderTarget[]; private planar!:THREE.WebGLRenderTarget;
  private mirror=new THREE.PerspectiveCamera(); private quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2)); private quadScene=new THREE.Scene(); private quadCam=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
  private passes=new Map<string,THREE.ShaderMaterial>(); private world:THREE.ShaderMaterial[]=[];
  private maps=new Map<string,THREE.Texture>(); private shared:Record<string,THREE.IUniform>;
  private depthMat=new THREE.MeshDepthMaterial({side:THREE.DoubleSide}); private floorMeshes:THREE.Object3D[]=[];
  staticRoot=new THREE.Group(); dynamicRoot=new THREE.Group(); viewRoot=new THREE.Group();
  drawCalls=0; triangles=0;
  map:GameMap=getMap('depot'); mapId=''; private sky!:THREE.Mesh; private mats=new Map<string,THREE.ShaderMaterial>(); private cubes:THREE.WebGLCubeRenderTarget[]=[];
  private lightmaps=new Map<string,[THREE.DataTexture,THREE.Data3DTexture]>(); casters=[0,1,2,3].map(()=>new THREE.Vector4()); ripples=Array.from({length:8},()=>new THREE.Vector4());

  constructor(canvas:HTMLCanvasElement,quality:Quality){
    this.quality=quality;
    this.gl=new THREE.WebGLRenderer({canvas,antialias:false,powerPreference:'high-performance',stencil:false});
    this.gl.autoClear=false; this.gl.info.autoReset=false; this.gl.outputColorSpace=THREE.LinearSRGBColorSpace;
    this.scene.add(this.staticRoot,this.dynamicRoot,this.viewRoot); this.camera.rotation.order='YXZ'; this.scene.add(this.camera);
    const white=new THREE.DataTexture(new Uint8Array([255,255,255,255]),1,1); white.needsUpdate=true;
    this.shared={
      lightMap:{value:white},probes:{value:null},probeMin:{value:new THREE.Vector3()},probeMax:{value:new THREE.Vector3()},probeN:{value:new THREE.Vector3()},
      sunDir:{value:new THREE.Vector3()},sunColor:{value:new THREE.Vector3()},shadowStatic:{value:null},shadowDynamic:{value:null},shadowMatrix:{value:new THREE.Matrix4()},
      lampPos:{value:Array.from({length:8},()=>new THREE.Vector3(0,-1000,0))},lampColor:{value:new THREE.Vector3(1,0.78,0.52).multiplyScalar(42)},flash:{value:this.flash},
      envMap:{value:null},envOn:{value:0},planarMap:{value:white},planarMatrix:{value:new THREE.Matrix4()},planarOn:{value:0},
      puddles:{value:Array.from({length:6},()=>new THREE.Vector4(999,999,0.01,0.01))},casters:{value:this.casters},ripples:{value:this.ripples},
      roomMin:{value:new THREE.Vector3()},roomMax:{value:new THREE.Vector3()},envPos:{value:new THREE.Vector3()},shadowTaps:{value:QUALITY[quality].taps},
    };
    this.sky=new THREE.Mesh(new THREE.SphereGeometry(95,48,24),new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,vertexShader:S.skyVert,fragmentShader:S.skyFrag,side:THREE.BackSide,depthWrite:false,
      uniforms:{skyColor:{value:new THREE.Vector3()},sunDir:this.shared.sunDir,sunColor:this.shared.sunColor,time:{value:0}}}));
    this.sky.renderOrder=-10; this.sky.frustumCulled=false; this.scene.add(this.sky);
  }

  material(mat:Mat|null,opts:{lightmap?:boolean;color?:THREE.ColorRepresentation;rough?:number;metal?:number;emissive?:[number,number,number];view?:boolean;floor?:boolean}={}){
    const q=QUALITY[this.quality]; const set=mat?TEXSET[mat]:null;
    const tint=mat?new THREE.Vector3(...(TINT[mat]??[1,1,1] as [number,number,number])):new THREE.Vector3().setFromColor(new THREE.Color(opts.color??0x888888));
    const defines:Record<string,any>={}; if(opts.lightmap)defines.LIGHTMAP=1; if(q.parallax&&mat&&opts.lightmap)defines.PARALLAX=q.parallax; if(opts.floor)defines.FLOOR=1;
    const uniforms:Record<string,THREE.IUniform>={...this.shared,
      albedoMap:{value:set?this.maps.get(set+'_a'):null},normalMap:{value:set?this.maps.get(set+'_n'):null},rmhMap:{value:set?this.maps.get(set+'_r'):null},
      tint:{value:tint},hasMaps:{value:set?1:0},flatRough:{value:opts.rough??0.6},metalBase:{value:opts.metal??0},roughMul:{value:1},
      paintMix:{value:set==='metal'&&mat!=='metal'?1:0},bump:{value:(mat&&BUMP[mat]||0.006)/(mat?TILE[mat]:1)},
      emissive:{value:new THREE.Vector3(...(opts.emissive??[0,0,0]))},viewModel:{value:opts.view?1:0},uvScale:{value:set&&MODEL_SETS.includes(set)?1/TILE[set]:1}};
    if(mat&&opts.color!==undefined) uniforms.tint.value.setFromColor(new THREE.Color(opts.color));
    const m=new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,vertexShader:S.worldVert,fragmentShader:S.worldFrag,uniforms,defines});
    this.world.push(m); return m;
  }

  async load(progress:(f:number,msg:string)=>void){
    const names=[...new Set(Object.values(TEXSET))].flatMap(s=>['a','n','r'].map(k=>s+'_'+k));
    const loader=new THREE.TextureLoader(); let n=0;
    await Promise.all(names.map(async name=>{
      const t=await loader.loadAsync(`./assets/${name}.webp`);
      t.wrapS=t.wrapT=THREE.RepeatWrapping; t.anisotropy=this.quality==='low'?2:this.gl.capabilities.getMaxAnisotropy();
      if(name.endsWith('_a')) t.colorSpace=THREE.SRGBColorSpace;
      this.maps.set(name,t); progress(++n/names.length*0.6,'텍스처');
    }));
    progress(0.8,'렌더 타깃'); this.buildTargets(); progress(1,'완료');
  }

  private async fetchLighting(id:string){
    let got=this.lightmaps.get(id); if(got) return got;
    const [lm,pr]=await Promise.all([bin(`./assets/lm_${id}.bin`),bin(`./assets/pr_${id}.bin`)]);
    const lmt=new THREE.DataTexture(decodeRGBE(lm),ATLAS,ATLAS,THREE.RGBAFormat,THREE.HalfFloatType);
    lmt.magFilter=lmt.minFilter=THREE.LinearFilter; lmt.needsUpdate=true;
    const [nx,ny,nz]=probeGrid(getMap(id)).n; const p3=new THREE.Data3DTexture(decodeRGBE(pr),nx*6,ny,nz);
    p3.format=THREE.RGBAFormat; p3.type=THREE.HalfFloatType; p3.magFilter=p3.minFilter=THREE.LinearFilter; p3.unpackAlignment=1; p3.needsUpdate=true;
    this.lightmaps.set(id,got=[lmt,p3]); return got;
  }

  async loadMap(id:string){
    const [lm,probes]=await this.fetchLighting(id);
    if(this.mapId===id) return;
    const m=this.map=getMap(id); this.mapId=id; const u=this.shared, P=probeGrid(m);
    u.lightMap.value=lm; u.probes.value=probes; u.probeMin.value.set(...P.min); u.probeMax.value.set(...P.max); u.probeN.value.set(...P.n);
    u.sunDir.value.set(...m.sun); u.sunColor.value.set(...m.sunColor);
    u.lampPos.value.forEach((v:THREE.Vector3,i:number)=>{const l=m.lamps[i]; if(l) v.set((l.min[0]+l.max[0])/2,l.min[1]-0.05,(l.min[2]+l.max[2])/2); else v.set(0,-1000,0);});
    u.puddles.value.forEach((v:THREE.Vector4,i:number)=>{const p=m.puddles[i]; if(p) v.set(...p); else v.set(999,999,0.01,0.01);});
    u.roomMin.value.set(-m.X,0,-m.Z); u.roomMax.value.set(m.X,m.indoor?m.H:16,m.Z); u.envPos.value.set(...m.env);
    (this.sky.material as THREE.ShaderMaterial).uniforms.skyColor.value.set(...m.sky);
    for(const o of [...this.staticRoot.children]){this.staticRoot.remove(o); const mesh=o as THREE.InstancedMesh; mesh.geometry?.dispose(); if(mesh.isInstancedMesh) mesh.dispose();}
    this.floorMeshes=[]; this.ripples.forEach(r=>r.set(0,0,0,0));
    this.buildWorld(); this.renderStaticShadow(); this.captureEnvironment(); this.resetExposure=true;
  }

  private mat(key:string,make:()=>THREE.ShaderMaterial){let m=this.mats.get(key);if(!m)this.mats.set(key,m=make());return m;}

  private buildWorld(){
    type G={p:number[];n:number[];u:number[];u2:number[];i:number[];mat:string;ground:boolean};
    const groups=new Map<string,G>();
    for(const f of buildFaces(this.map)){
      // chunk by side of the map so frustum culling has something to reject
      const cx=f.o[0]+f.u[0]/2, side=cx<-this.map.X/3?0:cx>this.map.X/3?2:1;
      const key=f.mat+'|'+side+(f.ground?'g':'');
      let g=groups.get(key); if(!g) groups.set(key,g={p:[],n:[],u:[],u2:[],i:[],mat:f.mat,ground:f.ground});
      const base=g.p.length/3, tile=TILE[f.mat], fit=f.mat==='wood';
      for(const [a,b] of [[0,0],[1,0],[1,1],[0,1]]){
        const p=[0,1,2].map(k=>f.o[k]+f.u[k]*a+f.v[k]*b); g.p.push(...p); g.n.push(...f.n);
        if(fit) g.u.push(a,b);
        else { // world-anchored texturing so neighbouring boxes line up
          const du=(p[0]*f.u[0]+p[1]*f.u[1]+p[2]*f.u[2])/(f.lu||1), dv=(p[0]*f.v[0]+p[1]*f.v[1]+p[2]*f.v[2])/(f.lv||1);
          g.u.push(du/tile,dv/tile);
        }
        g.u2.push((f.x+0.5+a*(f.w-1))/ATLAS,(f.y+0.5+b*(f.h-1))/ATLAS);
      }
      g.i.push(base,base+1,base+2,base,base+2,base+3);
    }
    for(const g of groups.values()){
      const geo=new THREE.BufferGeometry();
      geo.setAttribute('position',new THREE.Float32BufferAttribute(g.p,3)); geo.setAttribute('normal',new THREE.Float32BufferAttribute(g.n,3));
      geo.setAttribute('uv',new THREE.Float32BufferAttribute(g.u,2)); geo.setAttribute('uv2',new THREE.Float32BufferAttribute(g.u2,2)); geo.setIndex(g.i);
      const floor=g.ground&&g.p[1]>=-0.01;
      const mesh=new THREE.Mesh(geo,this.mat(g.mat+(g.ground?'|g':''),()=>this.material(g.mat,{lightmap:true,floor:g.ground}))); this.staticRoot.add(mesh); if(floor) this.floorMeshes.push(mesh);
    }
    this.buildProps();
  }

  private buildProps(){
    const {X,Z,boxes,barrels,lamps}=this.map;
    const rust=this.mat('prop-rust',()=>this.material('rust')), metal=this.mat('prop-metal',()=>this.material('metal')), lamp=this.mat('lamp',()=>this.material(null,{color:0x222222,emissive:[22,16,10]}));
    // barrels with rolled rims (instanced)
    const parts:[THREE.BufferGeometry,number][]=[[new THREE.CylinderGeometry(0.32,0.32,0.95,28),0.475],...[0.02,0.32,0.63,0.93].map(y=>[new THREE.TorusGeometry(0.323,0.016,8,32).rotateX(Math.PI/2),y] as [THREE.BufferGeometry,number])];
    const dummy=new THREE.Object3D();
    for(const [geo,y] of barrels.length?parts:[]){
      const uv=geo.getAttribute('uv'); for(let i=0;i<uv.count;i++) uv.setXY(i,uv.getX(i)*1.4,uv.getY(i)*0.7);
      const inst=new THREE.InstancedMesh(geo,rust,barrels.length);
      barrels.forEach((b,i)=>{dummy.position.set(b.x,y,b.z);dummy.rotation.set(0,i*2.1,0);dummy.updateMatrix();inst.setMatrixAt(i,dummy.matrix);});
      this.staticRoot.add(inst);
    }
    for(const l of lamps){
      const m=new THREE.Mesh(new THREE.BoxGeometry(l.max[0]-l.min[0],l.max[1]-l.min[1],l.max[2]-l.min[2]),lamp);
      m.position.set((l.min[0]+l.max[0])/2,(l.min[1]+l.max[1])/2,(l.min[2]+l.max[2])/2); this.staticRoot.add(m);
    }
    // pipes and conduits along the long walls
    if(this.map.indoor) for(const s of [-1,1]) for(const [y,r,m] of [[3.6,0.09,metal],[3.85,0.05,rust],[2.75,0.035,metal]] as const){
      const pipe=new THREE.Mesh(new THREE.CylinderGeometry(r,r,X*2,14).rotateZ(Math.PI/2),m); pipe.position.set(0,y,s*(Z-0.14-r)); this.staticRoot.add(pipe);
      for(let x=-X+2;x<=X-2;x+=4){const c=new THREE.Mesh(new THREE.BoxGeometry(0.07,r*2+0.04,0.16),rust);c.position.set(x,y,s*(Z-0.07));this.staticRoot.add(c);}
    }
    // bolts on column bases and scattered grit for close-up inspection
    let seed=7; const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
    const grit=new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1,0),this.mat('grit'+this.mapId,()=>this.material(null,{color:this.mapId==='snow'?0xc8d0dc:this.mapId==='desert'?0x8c6f48:0x3b352c,rough:0.85})),900);
    for(let i=0;i<900;i++){
      const nearWall=rnd()<0.6; const x=rnd()*(X*2-1)-X+0.5, z=nearWall?(rnd()<0.5?-1:1)*(Z-rnd()*rnd()*1.4):rnd()*(Z*2-1)-Z+0.5, s=0.006+rnd()*rnd()*0.028;
      dummy.position.set(x,s*0.3,z); dummy.scale.set(s,s*0.55,s*(0.6+rnd())); dummy.rotation.set(rnd()*3,rnd()*6,rnd()*3); dummy.updateMatrix(); grit.setMatrixAt(i,dummy.matrix);
    }
    this.staticRoot.add(grit);
    const bolts=new THREE.InstancedMesh(new THREE.CylinderGeometry(0.02,0.02,0.02,6),rust,boxes.filter(b=>b.mat==='rust'&&b.solid).length*4);
    let k=0; dummy.scale.set(1,1,1);
    for(const b of boxes.filter(b=>b.mat==='rust'&&b.solid)) for(const [a,c] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
      dummy.position.set((b.min[0]+b.max[0])/2+a*0.21,0.01,(b.min[2]+b.max[2])/2+c*0.21); dummy.rotation.set(0,0,0); dummy.updateMatrix(); bolts.setMatrixAt(k++,dummy.matrix);
    }
    if(k) this.staticRoot.add(bolts);
  }

  private buildTargets(){
    const q=QUALITY[this.quality];
    const depthRT=(s:number)=>{const t=new THREE.WebGLRenderTarget(s,s,{depthTexture:new THREE.DepthTexture(s,s,THREE.UnsignedIntType)});const d=t.depthTexture!;d.compareFunction=THREE.LessEqualCompare;d.magFilter=d.minFilter=THREE.LinearFilter;return t;};
    this.shadowStatic=depthRT(q.shadow); this.shadowDynamic=depthRT(q.shadow/2);
    this.shared.shadowStatic.value=this.shadowStatic.depthTexture; this.shared.shadowDynamic.value=this.shadowDynamic.depthTexture;
    this.sunCam.layers.enable(1); this.mirror.layers.enable(1);
  }

  private rt(w:number,h:number,opts:THREE.RenderTargetOptions={}){return new THREE.WebGLRenderTarget(Math.max(1,w|0),Math.max(1,h|0),{type:THREE.HalfFloatType,depthBuffer:false,...opts});}

  resize(){
    const q=QUALITY[this.quality]; const cw=innerWidth, ch=innerHeight;
    const scale=Math.min(devicePixelRatio,1.5)*q.scale*this.dynScale;
    this.gl.setPixelRatio(1); this.gl.setSize(Math.round(cw*Math.min(devicePixelRatio,1.5)),Math.round(ch*Math.min(devicePixelRatio,1.5)),false);
    const w=Math.round(cw*scale), h=Math.round(ch*scale);
    this.camera.aspect=cw/ch; this.camera.updateProjectionMatrix();
    [this.main,this.composite,this.planar,this.lum,...Object.values(this.half),...this.bloom,...this.bloomUp,...(this.adapt??[])].forEach(t=>t?.dispose());
    this.main=new THREE.WebGLRenderTarget(w,h,{count:3,type:THREE.HalfFloatType,samples:q.samples,depthTexture:new THREE.DepthTexture(w,h,THREE.UnsignedIntType)});
    this.half={ao:this.rt(w/2,h/2),ssr:this.rt(w/2,h/2),vol:this.rt(w/2,h/2)};
    this.composite=this.rt(w,h);
    this.bloom=[];this.bloomUp=[]; for(let i=1;i<=6;i++){this.bloom.push(this.rt(w>>i,h>>i));this.bloomUp.push(this.rt(w>>i,h>>i));}
    this.lum=this.rt(64,64,{generateMipmaps:true,minFilter:THREE.LinearMipmapNearestFilter});
    this.adapt=[this.rt(1,1),this.rt(1,1)]; this.resetExposure=true;
    const pw=Math.max(2,w*(q.planar||0.1)), ph=Math.max(2,h*(q.planar||0.1));
    this.planar=this.rt(pw,ph,{depthBuffer:true,samples:q.samples,generateMipmaps:true,minFilter:THREE.LinearMipmapLinearFilter,count:1});
  }

  private renderDepth(target:THREE.WebGLRenderTarget,roots:THREE.Object3D[]){
    const vis=[this.staticRoot,this.dynamicRoot,this.viewRoot].map(r=>r.visible);
    for(const r of [this.staticRoot,this.dynamicRoot,this.viewRoot]) r.visible=roots.includes(r);
    const hidden:THREE.Object3D[]=[]; this.scene.traverseVisible(o=>{if(o.userData.noShadow)hidden.push(o)}); hidden.forEach(o=>o.visible=false);
    this.sky.visible=false; this.scene.overrideMaterial=this.depthMat; this.gl.setRenderTarget(target); this.gl.clear(); this.gl.render(this.scene,this.sunCam); this.scene.overrideMaterial=null; this.sky.visible=true; hidden.forEach(o=>o.visible=true);
    [this.staticRoot,this.dynamicRoot,this.viewRoot].forEach((r,i)=>r.visible=vis[i]);
  }
  private renderStaticShadow(){
    const d=this.map.sun; this.sunCam.position.set(d[0]*60,d[1]*60,d[2]*60); this.sunCam.lookAt(0,0,0); this.sunCam.updateMatrixWorld();
    this.shared.shadowMatrix.value.multiplyMatrices(this.sunCam.projectionMatrix,this.sunCam.matrixWorldInverse);
    this.shared.shadowStatic.value=null; this.shared.shadowDynamic.value=null;
    this.renderDepth(this.shadowStatic,[this.staticRoot]); this.renderDepth(this.shadowDynamic,[]);
    this.shared.shadowStatic.value=this.shadowStatic.depthTexture; this.shared.shadowDynamic.value=this.shadowDynamic.depthTexture;
  }
  private captureEnvironment(){
    if(!this.cubes.length) this.cubes=[0,1].map(()=>new THREE.WebGLCubeRenderTarget(256,{type:THREE.HalfFloatType,generateMipmaps:true,minFilter:THREE.LinearMipmapLinearFilter}));
    const [first,second]=this.cubes, empty=new THREE.CubeTexture();
    const cam=new THREE.CubeCamera(0.1,100,first), cam2=new THREE.CubeCamera(0.1,100,second); cam.position.set(...this.map.env); cam2.position.copy(cam.position);
    this.dynamicRoot.visible=this.viewRoot.visible=false; this.shared.planarOn.value=0; this.shared.planarMap.value=null;
    // second capture samples the first, so reflections contain reflections without a feedback loop
    this.shared.envOn.value=0; this.shared.envMap.value=empty; cam.update(this.gl,this.scene);
    this.shared.envOn.value=1; this.shared.envMap.value=first.texture; cam2.update(this.gl,this.scene);
    this.shared.envMap.value=second.texture; this.dynamicRoot.visible=this.viewRoot.visible=true;
  }

  private pass(name:string,frag:string,uniforms:Record<string,any>,target:THREE.WebGLRenderTarget|null){
    let m=this.passes.get(name);
    if(!m){const u:Record<string,THREE.IUniform>={};for(const k in uniforms)u[k]={value:uniforms[k]};
      m=new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,vertexShader:S.fsVert,fragmentShader:frag,uniforms:u,depthTest:false,depthWrite:false});this.passes.set(name,m);}
    else for(const k in uniforms) m.uniforms[k].value=uniforms[k];
    this.quad.material=m; this.quad.frustumCulled=false; if(!this.quad.parent) this.quadScene.add(this.quad);
    this.gl.setRenderTarget(target); this.gl.render(this.quadScene,this.quadCam);
  }

  render(dt:number){
    const q=QUALITY[this.quality], gl=this.gl, cam=this.camera; this.time+=dt; gl.info.reset();
    cam.updateMatrixWorld();
    // moving casters
    this.shared.shadowDynamic.value=null; this.renderDepth(this.shadowDynamic,[this.dynamicRoot]); this.shared.shadowDynamic.value=this.shadowDynamic.depthTexture;
    (this.sky.material as THREE.ShaderMaterial).uniforms.time.value=this.time;
    for(const r of this.ripples) if(r.w>0){r.z+=dt; r.w=Math.max(0,r.w-dt*0.8);}
    // planar floor reflection from the mirrored camera
    this.shared.planarOn.value=0;
    if(q.planar){
      const m=this.mirror; m.fov=cam.fov; m.aspect=cam.aspect; m.near=cam.near; m.far=cam.far;
      const dir=new THREE.Vector3(0,0,-1).applyQuaternion(cam.quaternion), up=new THREE.Vector3(0,1,0).applyQuaternion(cam.quaternion);
      m.position.set(cam.position.x,-cam.position.y,cam.position.z); m.up.set(up.x,-up.y,up.z);
      m.lookAt(m.position.x+dir.x,m.position.y-dir.y,m.position.z+dir.z); m.updateMatrixWorld(); m.updateProjectionMatrix();
      this.shared.planarMatrix.value.set(0.5,0,0,0.5, 0,0.5,0,0.5, 0,0,0.5,0.5, 0,0,0,1).multiply(m.projectionMatrix).multiply(m.matrixWorldInverse);
      this.floorMeshes.forEach(f=>f.visible=false); this.viewRoot.visible=false; this.shared.planarMap.value=null;
      gl.setRenderTarget(this.planar); gl.clear(); gl.render(this.scene,m);
      this.floorMeshes.forEach(f=>f.visible=true); this.viewRoot.visible=true; this.shared.planarMap.value=this.planar.texture; this.shared.planarOn.value=1;
    }
    gl.setRenderTarget(this.main); gl.clear(); gl.render(this.scene,cam);
    this.drawCalls=gl.info.render.calls; this.triangles=gl.info.render.triangles;
    const [color,normal,spec]=this.main.textures, depth=this.main.depthTexture!;
    const cu={tDepth:depth,projInv:cam.projectionMatrixInverse,proj:cam.projectionMatrix,view:cam.matrixWorldInverse,viewInv:cam.matrixWorld};
    if(q.ao) this.pass('ao',S.aoFrag,{...cu,tNormal:normal},this.half.ao);
    if(q.ssr) this.pass('ssr',S.ssrFrag,{...cu,tNormal:normal,tColor:color,tSpec:spec},this.half.ssr);
    if(q.vol) this.pass('vol',S.volFrag,{...cu,shadowStatic:this.shadowStatic.depthTexture,shadowDynamic:this.shadowDynamic.depthTexture,shadowMatrix:this.shared.shadowMatrix.value,sunDir:this.shared.sunDir.value,sunColor:this.shared.sunColor.value,steps:q.steps,time:this.time,fogK:this.map.indoor?0.011:0.003,ceilY:this.map.indoor?this.map.H:12},this.half.vol);
    this.pass('composite',S.compositeFrag,{tColor:color,tSpec:spec,tNormal:normal,tDepth:depth,tAO:this.half.ao.texture,tSSR:this.half.ssr.texture,tVol:this.half.vol.texture,
      halfTexel:new THREE.Vector2(1/this.half.ao.width,1/this.half.ao.height),aoOn:q.ao?1:0,ssrOn:q.ssr?1:0,volOn:q.vol?1:0},this.composite);
    let src=this.composite;
    for(let i=0;i<6;i++){this.pass('down',S.downFrag,{tSrc:src.texture,texel:new THREE.Vector2(1/src.width,1/src.height),threshold:i?0:1.4},this.bloom[i]);src=this.bloom[i];}
    let up=this.bloom[5];
    for(let i=4;i>=0;i--){this.pass('up',S.upFrag,{tSrc:up.texture,tAdd:this.bloom[i].texture,texel:new THREE.Vector2(1/up.width,1/up.height)},this.bloomUp[i]);up=this.bloomUp[i];}
    this.pass('lum',S.lumFrag,{tSrc:this.composite.texture},this.lum);
    this.pass('adapt',S.adaptFrag,{tLum:this.lum.texture,tPrev:this.adapt[0].texture,dt,reset:this.resetExposure?1:0},this.adapt[1]);
    this.adapt.reverse(); this.resetExposure=false;
    this.pass('final',S.finalFrag,{tColor:this.composite.texture,tBloom:this.bloomUp[0].texture,tExposure:this.adapt[0].texture,texel:new THREE.Vector2(1/this.composite.width,1/this.composite.height),time:this.time%10,damage:this.damage,bloomOn:q.bloom?1:0},null);
  }
}

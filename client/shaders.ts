export const fsVert = `out vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`;

export const worldVert = `
out vec3 vW; out vec3 vN; out vec2 vUv;
#ifdef LIGHTMAP
in vec2 uv2; out vec2 vUv2;
#endif
uniform float viewModel, uvScale;
void main(){
  mat4 M=modelMatrix;
  #ifdef USE_INSTANCING
  M=modelMatrix*instanceMatrix;
  #endif
  vec4 w=M*vec4(position,1.);
  vW=w.xyz; vN=normalize(mat3(M)*normal); vUv=uv*uvScale;
  #ifdef LIGHTMAP
  vUv2=uv2;
  #endif
  gl_Position=projectionMatrix*viewMatrix*w;
  // view model: squash depth so weapon never clips into walls
  if(viewModel>0.5) gl_Position.z=(gl_Position.z+gl_Position.w)*0.02-gl_Position.w;
}`;

export const worldFrag = `
precision highp float; precision highp sampler3D; precision highp sampler2DShadow;
in vec3 vW; in vec3 vN; in vec2 vUv;
#ifdef LIGHTMAP
in vec2 vUv2; uniform sampler2D lightMap;
#endif
layout(location=0) out vec4 oColor;
layout(location=1) out vec4 oNormal;
layout(location=2) out vec4 oSpec;
uniform sampler2D albedoMap,normalMap,rmhMap; uniform vec3 tint; uniform float roughMul,metalBase,bump,paintMix,hasMaps,flatRough;
uniform vec3 emissive;
uniform sampler3D probes; uniform vec3 probeMin,probeMax,probeN;
uniform vec3 sunDir,sunColor; uniform sampler2DShadow shadowStatic,shadowDynamic; uniform mat4 shadowMatrix;
uniform vec3 lampPos[8]; uniform vec3 lampColor; uniform vec4 flash; // xyz position, w intensity
uniform samplerCube envMap; uniform float envOn, viewModel;
uniform sampler2D planarMap; uniform mat4 planarMatrix; uniform float planarOn;
uniform vec4 puddles[6]; uniform vec4 casters[4]; uniform vec4 ripples[8]; uniform vec3 roomMin,roomMax,envPos;
uniform int shadowTaps;

float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){return vnoise(p)*.55+vnoise(p*2.7)*.3+vnoise(p*7.3)*.15;}

vec3 probeSample(vec3 p,int d){
  vec3 g=clamp((p-probeMin)/(probeMax-probeMin),0.,1.)*(probeN-1.)+.5;
  return texture(probes,vec3((float(d)*probeN.x+g.x)/(probeN.x*6.),g.y/probeN.y,g.z/probeN.z)).rgb;
}
vec3 irradiance(vec3 p,vec3 n){ // ambient cube
  vec3 n2=n*n;
  return n2.x*probeSample(p,n.x>0.?0:1)+n2.y*probeSample(p,n.y>0.?2:3)+n2.z*probeSample(p,n.z>0.?4:5);
}
const vec2 POI[16]=vec2[](vec2(-.94,-.4),vec2(.95,-.77),vec2(-.09,-.93),vec2(.34,.29),vec2(-.92,.46),vec2(-.82,-.88),vec2(-.38,.28),vec2(.97,.76),
  vec2(.44,-.98),vec2(.54,-.47),vec2(-.26,-.42),vec2(.79,.19),vec2(-.24,.99),vec2(-.81,.91),vec2(.2,.79),vec2(.14,-.14));
float sunShadow(vec3 p,vec3 n){
  vec4 s=shadowMatrix*vec4(p+n*0.035,1.); vec3 q=s.xyz/s.w*.5+.5;
  if(q.x<0.||q.y<0.||q.x>1.||q.y>1.) return 1.;
  float a=hash(gl_FragCoord.xy)*6.283; mat2 R=mat2(cos(a),sin(a),-sin(a),cos(a));
  float sum=0.;
  for(int i=0;i<shadowTaps;i++){
    vec2 o=R*POI[i]*0.0008;
    sum+=min(texture(shadowStatic,vec3(q.xy+o,q.z-.0006)),texture(shadowDynamic,vec3(q.xy+o,q.z-.0006)));
  }
  return sum/float(shadowTaps);
}
// analytic capsule shadow + contact occlusion, so bodies are grounded even out of the sun
float bodyShadow(vec3 p,vec3 n){
  float vis=1.; vec3 L=normalize(sunDir);
  for(int i=0;i<4;i++){
    if(casters[i].w<.5) continue;
    vec3 c=casters[i].xyz; vec2 d=p.xz-c.xz; if(dot(d,d)>12.) continue;
    float h=p.y-c.y;
    float contact=n.y>.5&&h>-.15&&h<1.2 ? exp(-dot(d,d)*9.)*(1.-smoothstep(0.,1.2,h))*.55 : 0.;
    vec3 q=vec3(c.x,c.y+clamp(h,.25,1.55),c.z)-p; float r=length(q);
    float occ=clamp(dot(n,q/max(r,1e-3))*.6+.4,0.,1.)*min(1.,.07/(r*r+.02))*.5;
    float sh=0.;
    for(int k=0;k<5;k++){ vec3 s=c+vec3(0,.2+float(k)*.36,0)-p; float t=dot(s,L); if(t<=0.) continue;
      float e=length(s-L*t); sh=max(sh,(1.-smoothstep(.1,.3+t*.1,e))*(1.-smoothstep(1.,4.,t))); }
    vis*=1.-min(.85,contact+occ+sh*.75*step(.15,dot(n,L)));
  }
  return vis;
}
float D_GGX(float nh,float a){float a2=a*a,d=nh*nh*(a2-1.)+1.;return a2/(3.14159*d*d);}
float V_Smith(float nv,float nl,float a){float a2=a*a;return .5/(nl*sqrt(nv*nv*(1.-a2)+a2)+nv*sqrt(nl*nl*(1.-a2)+a2)+1e-5);}
vec3 F_Schlick(vec3 f0,float c){return f0+(1.-f0)*pow(1.-c,5.);}
vec3 brdfSpec(vec3 N,vec3 V,vec3 L,float a,vec3 f0){
  vec3 H=normalize(V+L); float nl=max(dot(N,L),0.),nv=max(dot(N,V),1e-3),nh=max(dot(N,H),0.),vh=max(dot(V,H),0.);
  return D_GGX(nh,a)*V_Smith(nv,nl,a)*F_Schlick(f0,vh)*nl*3.14159; // radiance convention: light colours are E/pi
}
void main(){
  vec3 Ng=normalize(vN); if(!gl_FrontFacing) Ng=-Ng;
  vec3 V=normalize(cameraPosition-vW);
  // screen-space cotangent frame
  vec3 dp1=dFdx(vW),dp2=dFdy(vW); vec2 du1=dFdx(vUv),du2=dFdy(vUv);
  vec3 p2=cross(dp2,Ng),p1=cross(Ng,dp1);
  vec3 T=p2*du1.x+p1*du2.x, B=p2*du1.y+p1*du2.y;
  float inv=inversesqrt(max(max(dot(T,T),dot(B,B)),1e-20)); T*=inv;B*=inv;
  vec2 uv=vUv;
  #ifdef PARALLAX
  { float dist=distance(cameraPosition,vW);
    if(dist<14.&&hasMaps>.5){
      vec3 vt=vec3(dot(V,normalize(T)),dot(V,normalize(B)),max(dot(V,Ng),.25));
      vec2 duv=-vt.xy/vt.z*bump/float(PARALLAX); float layer=1./float(PARALLAX), d=0.;
      float h=1.-textureGrad(rmhMap,uv,du1,du2).b;
      for(int i=0;i<PARALLAX;i++){ if(d>=h) break; uv+=duv; d+=layer; h=1.-textureGrad(rmhMap,uv,du1,du2).b; }
    } }
  #endif
  vec3 albedo=tint; float rough=flatRough, metal=metalBase, height=.6; vec3 N=Ng;
  if(hasMaps>.5){
    vec3 a=texture(albedoMap,uv).rgb; vec3 m=texture(rmhMap,uv).rgb;
    vec3 tn=texture(normalMap,uv).xyz*2.-1.; tn.y=-tn.y;
    // painted surfaces take the tint, chips and scratches keep their own colour
    float paint=mix(1.,1.-smoothstep(.04,.3,m.g+abs(a.r-a.b)),paintMix);
    albedo=a*mix(vec3(1.),tint,paint);
    rough=clamp(m.r*roughMul,.05,1.); metal=clamp(m.g+metalBase,0.,1.); height=m.b;
    N=normalize(T*tn.x+B*tn.y+Ng*max(tn.z,.2));
  }
  // large scale variation, grime near the floor and in vertical streaks
  vec2 wp=vW.xz+vW.y*vec2(.7,.4);
  float macro=fbm(wp*.45), grime=smoothstep(.5,.0,vW.y)*(.4+.6*fbm(wp*3.))*step(abs(Ng.y),.5)*(1.-viewModel);
  albedo*=.82+.36*macro; albedo*=1.-.45*grime; rough=clamp(rough+(fbm(wp*1.7)-.5)*.22+grime*.2,.05,1.);
  float wet=0.;
  #ifdef FLOOR
  if(Ng.y>.9){
    float m=0.;
    for(int i=0;i<6;i++){ vec2 q=(vW.xz-puddles[i].xy)/puddles[i].zw; float d=length(q)+(fbm(vW.xz*2.1)-.5)*.75; m=max(m,1.-smoothstep(.75,1.08,d)); }
    wet=m;
    float water=smoothstep(.35,.8,wet+(.55-height)*.6)*wet;
    albedo*=mix(1.,.42,wet); rough=mix(rough,.04,water); rough=mix(rough,rough*.55,wet);
    N=normalize(mix(N,Ng,water*.97));
    for(int i=0;i<8;i++){ if(ripples[i].w<=0.) continue; vec2 q=vW.xz-ripples[i].xy; float d=length(q), r=.15+ripples[i].z*1.1;
      float wave=sin((d-r)*30.)*exp(-(d-r)*(d-r)*24.)*ripples[i].w*water;
      N=normalize(N+vec3(q.x,0.,q.y)/max(d,.05)*wave*.3); }
  }
  #endif
  float nv=max(dot(N,V),1e-3), a=max(rough*rough,.012);
  vec3 f0=mix(vec3(.04),albedo,metal), diff=albedo*(1.-metal);
  float ao=mix(1.,.55+.5*smoothstep(.15,.7,height),hasMaps);
  vec3 probeN_=irradiance(vW,N), probeG=irradiance(vW,Ng);
  #ifdef LIGHTMAP
  vec3 lm=texture(lightMap,vUv2).rgb;
  vec3 indirect=lm*clamp((dot(probeN_,vec3(.33))+.05)/(dot(probeG,vec3(.33))+.05),.55,1.6);
  #else
  vec3 indirect=probeN_;
  #endif
  indirect*=ao;
  #ifdef LIGHTMAP
  indirect*=bodyShadow(vW,Ng);
  #endif
  float sh=sunShadow(vW,Ng);
  float nl=max(dot(N,sunDir),0.);
  vec3 F=F_Schlick(f0,nv);
  vec3 color=diff*(indirect+sunColor/3.14159*nl*sh*(1.-F*.5));
  color+=brdfSpec(N,V,sunDir,a,f0)*sunColor/3.14159*sh;
  // lamps: their diffuse is already in the lightmap, add specular (and diffuse for moving objects)
  for(int i=0;i<8;i++){
    vec3 d=lampPos[i]-vW; float r2=dot(d,d); vec3 L=d*inversesqrt(r2);
    float cl=.15+.85*max(L.y,0.); vec3 E=lampColor*cl/(max(r2,.5)*3.14159);
    color+=brdfSpec(N,V,L,max(a,.04),f0)*E*clamp(dot(indirect,vec3(.6)),0.,1.);
  }
  if(flash.w>0.){ vec3 d=flash.xyz-vW; float r2=dot(d,d); vec3 L=d*inversesqrt(r2);
    vec3 E=vec3(1.,.62,.3)*flash.w/(1.+r2*2.); color+=(diff*max(dot(N,L),0.)+brdfSpec(N,V,L,a,f0))*E; }
  // image based specular: parallax-corrected room cube, or planar mirror for the floor
  vec3 spec=vec3(0.); float fres=0.;
  if(envOn>.5){
    vec3 R=reflect(-V,N);
    vec3 bmin=roomMin,bmax=roomMax;
    vec3 t=max((bmax-vW)/R,(bmin-vW)/R); float d=min(min(t.x,t.y),t.z);
    vec3 dir=vW+R*d-envPos;
    vec3 env=textureLod(envMap,dir,rough*7.5).rgb;
    vec2 ab=vec2(1.-rough,0.); float fz=pow(1.-nv,5.);
    vec3 Fr=f0+(max(vec3(1.-rough),f0)-f0)*fz;
    vec3 k=Fr*mix(1.,.3,rough);
    float occ=clamp(dot(indirect,vec3(.33))/(dot(irradiance(vW,R),vec3(.33))+.03)*1.2,0.,1.);
    float planarW=0.;
    #ifdef FLOOR
    if(planarOn>.5&&Ng.y>.9&&vW.y<.05){
      vec4 pc=planarMatrix*vec4(vW,1.);
      vec2 puv=pc.xy/pc.w+N.xz*.06;
      planarW=1.-smoothstep(.12,.55,rough);
      vec3 pr=textureLod(planarMap,puv,rough*9.).rgb;
      env=mix(env,pr,planarW); occ=mix(occ,1.,planarW);
    }
    #endif
    spec=env*k*occ; color+=spec;
    fres=(1.-smoothstep(.2,.55,rough))*dot(k,vec3(.333))*(1.-planarW);
  }
  color+=emissive;
  oColor=vec4(color,1.);
  oNormal=vec4(N*.5+.5,viewModel>.5?1.:rough*.9);
  oSpec=vec4(spec,fres);
}`;

export const depthHelpers = `
uniform sampler2D tDepth; uniform mat4 projInv, viewInv, proj, view;
vec3 viewPos(vec2 uv){ float d=texture(tDepth,uv).r; vec4 p=projInv*vec4(uv*2.-1.,d*2.-1.,1.); return p.xyz/p.w; }
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
`;
export const aoFrag = depthHelpers+`
in vec2 vUv; out vec4 o; uniform sampler2D tNormal;
void main(){
  vec4 nr=texture(tNormal,vUv); if(nr.a>.95){o=vec4(1);return;}
  vec3 p=viewPos(vUv); vec3 n=normalize(mat3(view)*(nr.xyz*2.-1.));
  float ang=ign(gl_FragCoord.xy)*6.283, occ=0.; float R=.55;
  for(int i=0;i<12;i++){
    float k=(float(i)+.5)/12.; float a=ang+float(i)*2.39996;
    vec2 off=vec2(cos(a),sin(a))*k*R*proj[1][1]/max(-p.z,.3)*.5; off.x*=proj[0][0]/proj[1][1];
    vec3 q=viewPos(vUv+off); vec3 v=q-p; float l=length(v);
    occ+=max(0.,dot(n,v/(l+1e-4))-.08)*smoothstep(R*1.6,R*.3,l);
  }
  o=vec4(clamp(1.-occ/12.*2.1,0.,1.));
}`;
export const ssrFrag = depthHelpers+`
in vec2 vUv; out vec4 o; uniform sampler2D tNormal,tColor,tSpec;
void main(){
  o=vec4(0); if(texture(tSpec,vUv).a<.012) return;
  vec4 nr=texture(tNormal,vUv); vec3 p=viewPos(vUv), n=normalize(mat3(view)*(nr.xyz*2.-1.));
  vec3 r=reflect(normalize(p),n); if(r.z>.2) return;
  float stepL=.12; vec3 q=p+n*.03+r*stepL*ign(gl_FragCoord.xy);
  for(int i=0;i<36;i++){
    q+=r*stepL; stepL*=1.09;
    vec4 c=proj*vec4(q,1.); vec2 uv=c.xy/c.w*.5+.5; if(c.w<0.||uv.x<0.||uv.x>1.||uv.y<0.||uv.y>1.) return;
    float z=viewPos(uv).z, dz=z-q.z;
    if(dz>0.&&dz<stepL*1.6){
      vec2 e=smoothstep(vec2(0),vec2(.12),uv)*smoothstep(vec2(0),vec2(.12),1.-uv);
      float rough=nr.a/.9;
      o=vec4(min(textureLod(tColor,uv,0.).rgb,vec3(20)),e.x*e.y*(1.-float(i)/36.)*(1.-rough));
      return;
    }
  }
}`;
export const volFrag = depthHelpers+`
precision highp sampler2DShadow;
in vec2 vUv; out vec4 o; uniform sampler2DShadow shadowStatic,shadowDynamic; uniform mat4 shadowMatrix; uniform vec3 sunDir,sunColor; uniform int steps; uniform float time,fogK,ceilY;
void main(){
  vec3 vp=viewPos(vUv); vec3 cam=viewInv[3].xyz; vec3 wp=(viewInv*vec4(vp,1.)).xyz;
  vec3 d=wp-cam; float len=min(length(d),45.); d=normalize(d);
  float dt=len/float(steps), t=dt*ign(gl_FragCoord.xy); float g=.55, mu=dot(d,sunDir);
  float phase=(1.-g*g)/(4.*3.14159*pow(1.+g*g-2.*g*mu,1.5));
  float sum=0.;
  for(int i=0;i<steps;i++){
    vec3 p=cam+d*t; t+=dt;
    if(p.y>ceilY) continue;
    vec4 s=shadowMatrix*vec4(p,1.); vec3 q=s.xyz/s.w*.5+.5;
    float dust=.7+.6*fract(sin(dot(floor(p*1.3+vec3(time*.05)),vec3(12.9,78.2,37.7)))*437.5);
    sum+=min(texture(shadowStatic,q),texture(shadowDynamic,q))*dt*mix(1.,dust,.25);
  }
  o=vec4(sunColor*sum*phase*fogK+vec3(.0007,.0009,.0012)*len*fogK*90.,1.);
}`;
export const compositeFrag = `
in vec2 vUv; out vec4 o; uniform sampler2D tColor,tSpec,tNormal,tAO,tSSR,tVol,tDepth; uniform vec2 halfTexel; uniform float aoOn,ssrOn,volOn;
void main(){
  vec3 c=texture(tColor,vUv).rgb; bool vm=texture(tNormal,vUv).a>.95;
  float d=texture(tDepth,vUv).r;
  float ao=0., w=0.; vec3 vol=vec3(0); vec4 ssr=vec4(0);
  for(int i=0;i<4;i++){
    vec2 off=(vec2(i&1,i>>1)*2.-1.)*halfTexel; vec2 uv=vUv+off;
    float k=1./(1e-5+abs(texture(tDepth,uv).r-d)*1.);
    k=min(k,2e4);
    ao+=texture(tAO,uv).r*k; vol+=texture(tVol,uv).rgb*k; w+=k;
    ssr+=texture(tSSR,uv)*.25;
  }
  ao/=w; vol/=w;
  if(!vm){
    if(ssrOn>.5){ vec4 s=texture(tSpec,vUv); c+=ssr.a*s.a*ssr.rgb - s.rgb*ssr.a*step(.012,s.a)*.8; c=max(c,0.); }
    if(aoOn>.5) c*=mix(1.,ao,.92);
    if(volOn>.5) c+=vol;
  }
  o=vec4(c,1.);
}`;
export const downFrag = `
in vec2 vUv; out vec4 o; uniform sampler2D tSrc; uniform vec2 texel; uniform float threshold;
void main(){
  vec3 s=vec3(0); float W=0.;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    vec3 c=min(texture(tSrc,vUv+vec2(x,y)*texel*1.5).rgb,vec3(60)); float w=(x==0?2.:1.)*(y==0?2.:1.)/(1.+max(c.r,max(c.g,c.b))*.15); s+=c*w; W+=w;
  }
  s/=W; float l=max(s.r,max(s.g,s.b)); s*=max(l-threshold,0.)/(l+1e-4);
  o=vec4(s,1.);
}`;
export const upFrag = `
in vec2 vUv; out vec4 o; uniform sampler2D tSrc,tAdd; uniform vec2 texel;
void main(){
  vec3 s=texture(tSrc,vUv).rgb*4.;
  s+=(texture(tSrc,vUv+vec2(texel.x,0)).rgb+texture(tSrc,vUv-vec2(texel.x,0)).rgb+texture(tSrc,vUv+vec2(0,texel.y)).rgb+texture(tSrc,vUv-vec2(0,texel.y)).rgb)*2.;
  s+=texture(tSrc,vUv+texel).rgb+texture(tSrc,vUv-texel).rgb+texture(tSrc,vUv+vec2(texel.x,-texel.y)).rgb+texture(tSrc,vUv+vec2(-texel.x,texel.y)).rgb;
  o=vec4(s/16.+texture(tAdd,vUv).rgb,1.);
}`;
export const lumFrag = `
in vec2 vUv; out vec4 o; uniform sampler2D tSrc;
void main(){ float l=dot(texture(tSrc,vUv).rgb,vec3(.2126,.7152,.0722)); float w=1.-.6*length(vUv-.5); o=vec4(log(max(l,1e-3))*w,w,0,1); }`;
export const adaptFrag = `
in vec2 vUv; out vec4 o; uniform sampler2D tLum,tPrev; uniform float dt,reset;
void main(){
  vec2 s=textureLod(tLum,vec2(.5),10.).rg; float avg=exp(s.r/max(s.g,1e-3));
  float target=clamp(.2/avg,.35,3.2); float prev=texture(tPrev,vec2(.5)).r;
  float k=reset>.5?1.:1.-exp(-dt*(target>prev?1.1:2.4));
  o=vec4(mix(prev,target,k));
}`;
export const finalFrag = `
in vec2 vUv; out vec4 o; uniform sampler2D tColor,tBloom,tExposure; uniform vec2 texel; uniform float time,damage,bloomOn;
vec3 aces(vec3 x){ // fitted ACES
  const mat3 I=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777);
  const mat3 O=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602);
  x=I*x; vec3 a=x*(x+.0245786)-.000090537, b=x*(.983729*x+.4329510)+.238081; return clamp(O*(a/b),0.,1.);
}
void main(){
  float e=texture(tExposure,vec2(.5)).r;
  vec3 c=texture(tColor,vUv).rgb;
  vec3 n=(texture(tColor,vUv+vec2(texel.x,0)).rgb+texture(tColor,vUv-vec2(texel.x,0)).rgb+texture(tColor,vUv+vec2(0,texel.y)).rgb+texture(tColor,vUv-vec2(0,texel.y)).rgb)*.25;
  c=max(c+(c-n)*.18,0.);
  if(bloomOn>.5) c+=texture(tBloom,vUv).rgb*.045;
  c=aces(c*e);
  float r=length(vUv-.5);
  c*=1.-.28*smoothstep(.35,.85,r);
  c=mix(c,vec3(.45,.02,.01),damage*smoothstep(.2,.75,r));
  c=pow(c,vec3(1./2.2));
  c+=(fract(sin(dot(vUv*999.+time,vec2(12.9898,78.233)))*43758.5453)-.5)/160.;
  o=vec4(c,1.);
}`;

export const skyVert = `out vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`;
export const skyFrag = `
in vec3 vD; layout(location=0) out vec4 oColor; layout(location=1) out vec4 oNormal; layout(location=2) out vec4 oSpec;
uniform vec3 skyColor,sunDir,sunColor; uniform float time;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
float fbm(vec2 p){float t=0.,a=.5;for(int i=0;i<5;i++){t+=a*n(p);p*=2.1;a*=.5;}return t;}
void main(){
  vec3 d=normalize(vD); float up=max(d.y,0.);
  vec3 c=mix(skyColor*1.15+vec3(.6,.55,.5),skyColor*vec3(.42,.55,.8),pow(up,.45));
  float cl=smoothstep(.45,.82,fbm(d.xz/(up+.12)*1.4+time*.004));
  c=mix(c,vec3(4.6,4.5,4.4),cl*smoothstep(0.,.15,d.y)*.8);
  float s=max(dot(d,sunDir),0.); c+=sunColor*(pow(s,900.)*4.+pow(s,8.)*.12);
  if(d.y<0.) c=mix(c,vec3(.5,.45,.38),smoothstep(0.,-.2,d.y));
  oColor=vec4(c,1.); oNormal=vec4(.5,.5,1.,1.); oSpec=vec4(0);
}`;

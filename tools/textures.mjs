// Procedural, tileable PBR sets: albedo (sRGB), normal, and RMH (roughness, metal, height).
import sharp from 'sharp';
const S=1024;
const hash=(x,y,s)=>{let h=Math.imul(x,374761393)^Math.imul(y,668265263)^Math.imul(s,2246822519);h=Math.imul(h^(h>>>13),1274126177);return((h^(h>>>16))>>>0)/4294967296;};
const smooth=t=>t*t*(3-2*t);
function noise(u,v,p,s){const x=u*p,y=v*p,i=Math.floor(x),j=Math.floor(y),a=smooth(x-i),b=smooth(y-j),m=n=>((n%p)+p)%p;
  const h=(q,r)=>hash(m(q),m(r),s);return (h(i,j)*(1-a)+h(i+1,j)*a)*(1-b)+(h(i,j+1)*(1-a)+h(i+1,j+1)*a)*b;}
const fbm=(u,v,p,s,o=5)=>{let t=0,a=0.5,n=0;for(let k=0;k<o;k++){t+=a*noise(u,v,p<<k,s+k*17);n+=a;a*=0.55;}return t/n;};
const clamp=x=>Math.max(0,Math.min(1,x)), mix=(a,b,t)=>a+(b-a)*t, step=(a,b,x)=>smooth(clamp((x-a)/(b-a)));
const col=(a,b,t)=>[mix(a[0],b[0],t),mix(a[1],b[1],t),mix(a[2],b[2],t)];
const mats={
  floor(u,v){const n=fbm(u,v,6,1,7),g=fbm(u,v,128,2,3),stain=step(0.52,0.75,fbm(u,v,4,3,6)),crack=(1-step(0.0,0.006,Math.abs(fbm(u,v,5,4,6)-0.5)))*step(0.5,0.7,fbm(u,v,3,8));
    const joint=Math.min(Math.abs(u-0.5),u,1-u,Math.abs(v-0.5),v,1-v)<0.0025?1:0, pit=step(0.78,0.86,noise(u,v,220,5));
    let c=col([108,104,96],[150,145,134],n);c=col(c,[62,56,48],stain*0.55);const k=(0.86+g*0.28)*(1-0.5*crack)*(1-0.6*joint)*(1-0.14*pit);
    return{c:c.map(x=>x*k),h:0.6+g*0.08+n*0.1-crack*0.25-joint*0.35-pit*0.15,r:clamp(0.78-stain*0.38+(g-0.5)*0.25),m:0};},
  wall(u,v){const n=fbm(u,v,5,11,7),g=fbm(u,v,96,12,3),streak=step(0.5,0.8,noise(u,v*0.06,48,13))*step(0.3,0.8,fbm(u,v,3,14));
    const seam=Math.min(Math.abs(u-0.5),u,1-u,v,1-v)<0.003?1:0, hole=[[.08,.12],[.42,.12],[.58,.12],[.92,.12],[.08,.88],[.42,.88],[.58,.88],[.92,.88]].some(([a,b])=>Math.hypot(u-a,v-b)<0.012)?1:0;
    let c=col([160,154,142],[188,182,168],n);c=col(c,[112,100,82],streak*0.55);const k=(0.9+g*0.2)*(1-0.45*seam)*(1-0.55*hole);
    return{c:c.map(x=>x*k),h:0.6+g*0.07+n*0.06-seam*0.3-hole*0.4,r:clamp(0.84+(g-0.5)*0.2),m:0};},
  brick(u,v){const rows=16,cols=6,row=Math.floor(v*rows),x=u*cols+(row%2)*0.5,bx=Math.floor(x),fx=x-bx,fy=v*rows-row;
    const edge=Math.min(fx/cols,(1-fx)/cols,fy/rows,(1-fy)/rows)+(fbm(u,v,64,21,3)-0.5)*0.006, brick=step(0.0022,0.0062,edge);
    const id=hash(bx%cols,row,22),g=fbm(u,v,128,23,3),n=fbm(u,v,24,24,5);
    const bc=col(col([128,52,36],[165,80,50],id),[72,40,34],step(0.75,1,hash(row,bx%cols,25))).map(x=>x*(0.75+n*0.5));
    const c=col([150,142,128],bc,brick).map(x=>x*(0.85+g*0.3)*(1-0.2*step(0.55,0.8,fbm(u,v,4,26))));
    return{c,h:mix(0.3,0.66+n*0.18+id*0.06,brick)+g*0.06,r:mix(0.95,0.72+(n-0.5)*0.3,brick),m:0};},
  metal(u,v){const w=Math.sin(u*Math.PI*2*16),rib=clamp(w*1.6*0.5+0.5),n=fbm(u,v,6,31,7),scr=step(0.84,0.92,noise(u*0.12,v,300,32))*step(0.5,0.7,fbm(u,v,8,33));
    const chip=step(0.69,0.72,fbm(u,v,12,34,7)+0.06*step(0.8,1,1-v)), dirt=step(0.45,0.85,fbm(u,v,3,35,6))*0.6+step(0.75,1,1-v)*0.35;
    let c=col([188,188,188],[222,222,222],n);c=col(c,[108,92,76],dirt*0.6);c=col(c,[104,52,28],chip);c=col(c,[228,226,220],scr*0.1);
    return{c,h:0.2+rib*0.6+n*0.04-chip*0.04,r:clamp(mix(0.42+dirt*0.35+(n-0.5)*0.3,0.85,chip)),m:scr*0.8+chip*0.15,paint:1-Math.max(chip,scr*0.8)};},
  rust(u,v){const n=fbm(u,v,8,41,7),g=fbm(u,v,128,42,3),r=step(0.45,0.68,fbm(u,v,5,43,7));
    const c=col(col([72,74,76],[96,96,96],n),col([86,40,20],[148,78,34],g),r);
    return{c,h:0.5+r*(g-0.5)*0.5+n*0.1,r:mix(0.38,0.82,r)+(n-0.5)*0.2,m:mix(0.9,0.15,r)};},
  wood(u,v){const frame=u<0.09||u>0.91||v<0.09||v>0.91, diag=!frame&&Math.abs(u-v)<0.065, pl=frame?((u<0.09||u>0.91)?u*11:v*11+9):diag?(u+v)*0+20:Math.floor(v*6);
    const along=diag?(u+v)/2:frame&&(u<0.09||u>0.91)?v:u, across=diag?u-v:frame&&(u<0.09||u>0.91)?u:v, id=hash(Math.floor(pl),3,51);
    const grain=fbm(along*0.12+id,across+noise(u,v,7,52)*0.03,160,53,4), n=fbm(u,v,6,54,6);
    const gap=(Math.min(Math.abs(u-0.09),Math.abs(u-0.91),Math.abs(v-0.09),Math.abs(v-0.91))<0.004)||(diag&&Math.abs(Math.abs(u-v)-0.065)<0.006)||(!frame&&!diag&&Math.abs(v*6-Math.round(v*6))<0.02)?1:0;
    const nail=[[.045,.045],[.955,.045],[.045,.955],[.955,.955],[.5,.045],[.5,.955],[.045,.5],[.955,.5]].some(([a,b])=>Math.hypot(u-a,v-b)<0.011)?1:0;
    let c=col([126,84,42],[190,142,82],grain*0.75+id*0.35);c=col(c,[96,82,62],step(0.45,0.8,n)*0.55);c=c.map(x=>x*(1-0.65*gap)*(frame||diag?0.9:1));
    if(nail)c=[70,62,55];return{c,h:(frame||diag?0.78:0.55)+grain*0.12-gap*0.45+nail*0.1,r:nail?0.4:0.68+(grain-0.5)*0.3,m:nail?0.8:0};},
  hazard(u,v){const s=Math.floor((u+v)*8)%2,n=fbm(u,v,8,61,6),wear=step(0.6,0.68,fbm(u,v,14,62,7));
    const c=col(s?[215,166,20]:[28,27,25],[118,112,100],wear);return{c:c.map(x=>x*(0.8+n*0.35)),h:0.6-wear*0.1+n*0.05,r:0.55+wear*0.3,m:0};},
  roof(u,v){const rib=clamp(Math.sin(u*Math.PI*2*8)*1.5*0.5+0.5),n=fbm(u,v,6,71,6);const c=col([112,114,112],[138,138,134],n).map(x=>x*(0.85+rib*0.2));
    return{c,h:0.2+rib*0.6,r:0.6+n*0.2,m:0.4};},
  sand(u,v){const n=fbm(u,v,5,81,7),g=noise(u,v,300,82),rip=Math.sin((v*14+fbm(u,v,4,83)*2.5)*Math.PI*2)*0.5+0.5,peb=step(0.8,0.86,noise(u,v,90,84));
    const c=col([172,138,92],[208,176,126],n).map(x=>x*(0.86+g*0.26+rip*0.05)*(1-peb*0.3));return{c,h:0.4+rip*0.2+n*0.2+peb*0.2,r:0.92,m:0};},
  snow(u,v){const n=fbm(u,v,4,91,7),g=noise(u,v,400,92),tr=step(0.55,0.75,fbm(u,v,7,93,5));
    const c=col([224,230,240],[246,248,252],n).map(x=>x*(0.95+g*0.08)*(1-tr*0.07));return{c,h:0.5+n*0.35-tr*0.2,r:clamp(0.55+(g-0.5)*0.5),m:0};},
  asphalt(u,v){const n=fbm(u,v,5,101,6),g=noise(u,v,330,102),ag=step(0.68,0.8,noise(u,v,200,103)),crack=(1-step(0,0.007,Math.abs(fbm(u,v,4,104,6)-0.5)))*step(0.48,0.66,fbm(u,v,3,105));
    const c=col([52,53,56],[82,81,80],n).map(x=>x*(0.8+g*0.4+ag*0.45)*(1-crack*0.6));return{c,h:0.5+g*0.2+ag*0.15-crack*0.3,r:clamp(0.82-n*0.12),m:0};},
  stone(u,v){const rows=6,row=Math.floor(v*rows),x=u*4+(row%2)*0.5,bx=Math.floor(x)%4,fx=x-Math.floor(x),fy=v*rows-row,n=fbm(u,v,10,111,6),g=fbm(u,v,128,112,3);
    const edge=Math.min(fx/4,(1-fx)/4,fy/rows,(1-fy)/rows)+(fbm(u,v,48,113,3)-0.5)*0.012,blk=step(0.002,0.008,edge),id=hash(bx,row,114);
    const c=col([128,112,86],col([176,146,102],[196,170,128],id),blk).map(x=>x*(0.72+n*0.5+g*0.14));return{c,h:mix(0.3,0.62+n*0.25,blk),r:0.9,m:0};},
  gun(u,v){const br=noise(u*0.06,v,600,121),n=fbm(u,v,8,122,6),wear=step(0.64,0.78,fbm(u,v,14,123,6)),sc=step(0.83,0.9,noise(u,v*0.04,300,124))*step(0.55,0.7,n);
    const c=col([150,152,156],[235,232,226],Math.max(wear*0.55,sc)).map(x=>x*(0.85+br*0.2+n*0.1));return{c,h:0.5+br*0.08,r:clamp(0.42-wear*0.18+(n-0.5)*0.4),m:0.8};},
  poly(u,v){const g=noise(u,v,256,131),n=fbm(u,v,6,132,5),sc=step(0.82,0.9,noise(u*0.05,v,400,133))*step(0.55,0.7,n);
    const c=col([200,200,200],[240,240,240],n).map(x=>x*(0.9+g*0.14+sc*0.3));return{c,h:0.4+g*0.35,r:clamp(0.55+(g-0.5)*0.25-sc*0.2),m:0};},
  grain(u,v){const w=noise(u,v,5,141),g=fbm(u*0.1,v+w*0.04,90,142,4),n=fbm(u,v,6,143,6);
    const c=col([96,44,18],[176,96,42],g*0.8+n*0.3).map(x=>x*(0.8+noise(u*0.2,v,200,144)*0.3));return{c,h:0.5+g*0.15,r:clamp(0.34+(n-0.5)*0.4),m:0};},
};
const only=process.argv.slice(2);
for(const [name,fn] of Object.entries(mats)){
  if(only.length&&!only.includes(name)) continue;
  const al=Buffer.alloc(S*S*3),rmh=Buffer.alloc(S*S*3),nm=Buffer.alloc(S*S*3),H=new Float32Array(S*S);
  for(let y=0;y<S;y++)for(let x=0;x<S;x++){
    const p=fn(x/S,y/S),i=y*S+x;H[i]=p.h;
    for(let k=0;k<3;k++)al[i*3+k]=clamp(p.c[k]/255)*255;
    rmh[i*3]=clamp(p.r)*255;rmh[i*3+1]=clamp(p.m)*255;rmh[i*3+2]=clamp(p.h)*255;
  }
  const depth={brick:9,metal:14,wood:9,roof:14,floor:5,wall:5,rust:4,hazard:3,sand:5,snow:4,asphalt:4,stone:9,gun:1.2,poly:2,grain:2}[name];
  for(let y=0;y<S;y++)for(let x=0;x<S;x++){
    const h=(a,b)=>H[((b+S)%S)*S+((a+S)%S)];
    const nx=-(h(x+1,y)-h(x-1,y))*depth, ny=-(h(x,y+1)-h(x,y-1))*depth, l=Math.hypot(nx,ny,1), i=(y*S+x)*3;
    nm[i]=(nx/l*0.5+0.5)*255;nm[i+1]=(ny/l*0.5+0.5)*255;nm[i+2]=(1/l*0.5+0.5)*255;
  }
  for(const [suffix,buf] of [['a',al],['n',nm],['r',rmh]])
    await sharp(buf,{raw:{width:S,height:S,channels:3}}).webp({quality:suffix==='a'?90:94}).toFile(`public/assets/${name}_${suffix}.webp`);
  console.log('texture',name);
}

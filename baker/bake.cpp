// Offline CPU path tracer: multi-bounce diffuse lightmaps + ambient-cube irradiance probes.
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <fstream>
#include <string>
#include <thread>
#include <vector>
using std::vector;
struct V{float x,y,z;V(float a=0,float b=0,float c=0):x(a),y(b),z(c){}V operator+(V o)const{return{x+o.x,y+o.y,z+o.z};}V operator-(V o)const{return{x-o.x,y-o.y,z-o.z};}V operator*(float s)const{return{x*s,y*s,z*s};}V operator*(V o)const{return{x*o.x,y*o.y,z*o.z};}float operator[](int i)const{return (&x)[i];}};
static float dot(V a,V b){return a.x*b.x+a.y*b.y+a.z*b.z;}
static V norm(V a){return a*(1.f/std::sqrt(dot(a,a)));}
struct Box{V mn,mx,alb;};struct Lamp{V mn,mx,col;float I;};struct Face{int x,y,w,h;V o,u,v,n;};
struct Node{V mn,mx;int l=-1,r=-1,s=0,c=0;};
static vector<Box> B;static vector<Node> N;static vector<Lamp> L;static V sunD,sunC,skyC;
static int build(int s,int c){
  Node n;n.mn={1e9f,1e9f,1e9f};n.mx={-1e9f,-1e9f,-1e9f};
  for(int i=s;i<s+c;i++){n.mn={std::min(n.mn.x,B[i].mn.x),std::min(n.mn.y,B[i].mn.y),std::min(n.mn.z,B[i].mn.z)};n.mx={std::max(n.mx.x,B[i].mx.x),std::max(n.mx.y,B[i].mx.y),std::max(n.mx.z,B[i].mx.z)};}
  int id=N.size();N.push_back(n);
  if(c<=4){N[id].s=s;N[id].c=c;return id;}
  V e=n.mx-n.mn;int a=e.x>e.z?(e.x>e.y?0:1):(e.z>e.y?2:1);
  std::nth_element(B.begin()+s,B.begin()+s+c/2,B.begin()+s+c,[a](const Box&p,const Box&q){return p.mn[a]+p.mx[a]<q.mn[a]+q.mx[a];});
  int l=build(s,c/2),r=build(s+c/2,c-c/2);N[id].l=l;N[id].r=r;return id;
}
static inline bool slab(V mn,V mx,V o,V inv,float tmax,float&t,int&axis){
  float t0=0,t1=tmax;int ax=0;
  for(int i=0;i<3;i++){float a=(mn[i]-o[i])*inv[i],b=(mx[i]-o[i])*inv[i];if(a>b)std::swap(a,b);if(a>t0){t0=a;ax=i;}if(b<t1)t1=b;if(t0>t1)return false;}
  t=t0;axis=ax;return true;
}
static int trace(V o,V d,float tmax,float&th,V&nh){
  V inv{1.f/(std::fabs(d.x)<1e-8f?1e-8f:d.x),1.f/(std::fabs(d.y)<1e-8f?1e-8f:d.y),1.f/(std::fabs(d.z)<1e-8f?1e-8f:d.z)};
  int st[64],sp=0,hit=-1;st[sp++]=0;float t;int ax;th=tmax;
  while(sp){const Node&n=N[st[--sp]];if(!slab(n.mn,n.mx,o,inv,th,t,ax))continue;
    if(n.l<0){for(int i=n.s;i<n.s+n.c;i++)if(slab(B[i].mn,B[i].mx,o,inv,th,t,ax)&&t<th&&t>0){th=t;hit=i;float s=d[ax]>0?-1.f:1.f;nh={ax==0?s:0,ax==1?s:0,ax==2?s:0};}}
    else{st[sp++]=n.l;st[sp++]=n.r;}}
  return hit;
}
struct Rng{uint64_t s;float f(){s^=s<<13;s^=s>>7;s^=s<<17;return (s>>40)*(1.f/16777216.f);}};
static V cosine(V n,float u1,float u2){
  V t=norm(std::fabs(n.y)<0.9f?V{n.z,0,-n.x}:V{0,-n.z,n.y});V b{n.y*t.z-n.z*t.y,n.z*t.x-n.x*t.z,n.x*t.y-n.y*t.x};
  float r=std::sqrt(u1),p=6.2831853f*u2;return t*(r*std::cos(p))+b*(r*std::sin(p))+n*std::sqrt(std::max(0.f,1-u1));
}
// direct light from static lamps, returned as irradiance / pi
static V lampLight(V p,V n,Rng&g){
  V sum;
  for(const Lamp&l:L){
    V q{l.mn.x+(l.mx.x-l.mn.x)*g.f(),l.mn.y-0.01f,l.mn.z+(l.mx.z-l.mn.z)*g.f()};
    V d=q-p;float r2=dot(d,d),r=std::sqrt(r2);d=d*(1/r);float cs=dot(n,d),cl=0.15f+0.85f*std::max(0.f,d.y);
    if(cs<=0||r2>500)continue;float th;V nh;if(trace(p,d,r-0.02f,th,nh)>=0)continue;
    sum=sum+l.col*(l.I*cs*cl/(std::max(r2,0.25f)*3.14159f));
  }
  return sum;
}
static V radiance(V o,V d,Rng&g){
  V acc,thr{1,1,1};
  for(int bounce=0;bounce<5;bounce++){
    float t;V n;int h=trace(o,d,1e9f,t,n);
    if(h<0){float k=std::max(0.f,d.y);acc=acc+thr*(d.y>-0.05f?skyC*(0.65f+0.35f*k):V{0.3f,0.27f,0.22f});break;}
    V p=o+d*t+n*0.002f;thr=thr*B[h].alb;
    V direct=lampLight(p,n,g);
    float cs=dot(n,sunD);if(cs>0){float ts;V ns;if(trace(p,sunD,1e9f,ts,ns)<0)direct=direct+sunC*(cs/3.14159f);}
    acc=acc+thr*direct;
    o=p;d=cosine(n,g.f(),g.f());
  }
  float m=std::max(acc.x,std::max(acc.y,acc.z));if(m>24)acc=acc*(24/m); // firefly clamp
  return acc;
}
static V gather(V p,V n,int spp,Rng&g){
  V s;int q=std::sqrt((float)spp);
  for(int i=0;i<q;i++)for(int j=0;j<q;j++)s=s+radiance(p,cosine(n,(i+g.f())/q,(j+g.f())/q),g);
  return s*(1.f/(q*q))+lampLight(p,n,g);
}
template<class F>static void parallel(int n,F f){std::atomic<int>next{0};vector<std::thread>t;for(unsigned k=0;k<std::thread::hardware_concurrency();k++)t.emplace_back([&]{for(int i;(i=next++)<n;)f(i);});for(auto&x:t)x.join();}
static void rgbe(V c,uint8_t*o){float m=std::max(c.x,std::max(c.y,c.z));if(m<1e-5f){o[0]=o[1]=o[2]=o[3]=0;return;}int e;float s=std::frexp(m,&e)*256.f/m;o[0]=c.x*s;o[1]=c.y*s;o[2]=c.z*s;o[3]=e+128;}
int main(int argc,char**argv){
  std::string id=argc>1?argv[1]:"depot";int spp=argc>2?atoi(argv[2]):64;
  std::ifstream f("baker/scenes/"+id+".txt");int A,n;int pn[3];V pmn,pmx;
  f>>A>>pn[0]>>pn[1]>>pn[2]>>pmn.x>>pmn.y>>pmn.z>>pmx.x>>pmx.y>>pmx.z;
  auto rv=[&](V&v){f>>v.x>>v.y>>v.z;};
  rv(sunD);rv(sunC);rv(skyC);f>>n;B.resize(n);for(auto&b:B){rv(b.mn);rv(b.mx);rv(b.alb);}
  vector<Box> solid=B;build(0,B.size());
  f>>n;L.resize(n);for(auto&l:L){rv(l.mn);rv(l.mx);rv(l.col);f>>l.I;}
  f>>n;vector<Face>F(n);for(auto&c:F){f>>c.x>>c.y>>c.w>>c.h;rv(c.o);rv(c.u);rv(c.v);rv(c.n);}
  vector<V>img(A*A);vector<uint8_t>valid(A*A,0);
  auto inside=[&](V p){for(const Box&b:solid)if(p.x>b.mn.x&&p.x<b.mx.x&&p.y>b.mn.y&&p.y<b.mx.y&&p.z>b.mn.z&&p.z<b.mx.z)return true;return false;};
  std::atomic<int>done{0};
  parallel(F.size(),[&](int k){
    const Face&c=F[k];Rng g{0x9E3779B97F4A7C15ull*(k+1)};
    vector<V>t(c.w*c.h);vector<uint8_t>ok(c.w*c.h,0);
    for(int j=0;j<c.h;j++)for(int i=0;i<c.w;i++){
      V p=c.o+c.u*((i+0.5f)/c.w)+c.v*((j+0.5f)/c.h)+c.n*0.004f;
      if(inside(p))continue;t[j*c.w+i]=gather(p,c.n,spp,g);ok[j*c.w+i]=1;
    }
    // fill texels hidden under props from neighbours, then edge-preserving smoothing
    for(int it=0;it<8;it++){auto o2=ok;for(int j=0;j<c.h;j++)for(int i=0;i<c.w;i++)if(!ok[j*c.w+i]){V s;int m=0;for(int b=-1;b<=1;b++)for(int a=-1;a<=1;a++){int x=i+a,y=j+b;if(x>=0&&y>=0&&x<c.w&&y<c.h&&ok[y*c.w+x]){s=s+t[y*c.w+x];m++;}}if(m){t[j*c.w+i]=s*(1.f/m);o2[j*c.w+i]=1;}}ok=o2;}
    for(int pass=0;pass<2;pass++){auto src=t;for(int j=0;j<c.h;j++)for(int i=0;i<c.w;i++){V s;float W=0;V mid=src[j*c.w+i];float lm=mid.x+mid.y+mid.z+0.05f;
      for(int b=-2;b<=2;b++)for(int a=-2;a<=2;a++){int x=i+a*(pass+1),y=j+b*(pass+1);if(x<0||y<0||x>=c.w||y>=c.h)continue;V q=src[y*c.w+x];float d=(q.x+q.y+q.z+0.05f-lm)/lm;float w=std::exp(-(a*a+b*b)/4.f-d*d*3.f);s=s+q*w;W+=w;}
      t[j*c.w+i]=s*(1/W);}}
    for(int j=-2;j<c.h+2;j++)for(int i=-2;i<c.w+2;i++){int x=c.x+i,y=c.y+j;if(x<0||y<0||x>=A||y>=A)continue;img[y*A+x]=t[std::clamp(j,0,c.h-1)*c.w+std::clamp(i,0,c.w-1)];}
    int d=++done;if(d%200==0)fprintf(stderr,"face %d/%zu\n",d,F.size());
  });
  vector<uint8_t>out(A*A*4);for(int i=0;i<A*A;i++)rgbe(img[i],&out[i*4]);
  std::ofstream("public/assets/lm_"+id+".bin",std::ios::binary).write((char*)out.data(),out.size());
  // probes: x segments hold the six ambient-cube directions
  int PX=pn[0]*6;vector<uint8_t>pr(PX*pn[1]*pn[2]*4);
  const V dirs[6]={{1,0,0},{-1,0,0},{0,1,0},{0,-1,0},{0,0,1},{0,0,-1}};
  parallel(pn[0]*pn[1]*pn[2],[&](int k){
    int i=k%pn[0],j=(k/pn[0])%pn[1],l=k/(pn[0]*pn[1]);Rng g{0xD1B54A32D192ED03ull*(k+1)};
    V p{pmn.x+(pmx.x-pmn.x)*i/(pn[0]-1),pmn.y+(pmx.y-pmn.y)*j/(pn[1]-1),pmn.z+(pmx.z-pmn.z)*l/(pn[2]-1)};
    for(int up=0;up<12&&inside(p);up++)p.y+=0.3f;
    for(int d=0;d<6;d++)rgbe(gather(p,dirs[d],64,g),&pr[((l*pn[1]+j)*PX+d*pn[0]+i)*4]);
  });
  std::ofstream("public/assets/pr_"+id+".bin",std::ios::binary).write((char*)pr.data(),pr.size());
  fprintf(stderr,"bake complete\n");
}

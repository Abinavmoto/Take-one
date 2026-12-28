// All dimensions in mm. The crank and rod lie in XY, and the pin axes
// are parallel to Z. Bodies share one mesh. Playback changes only transforms.
const {sin,cos,atan2,sqrt,PI,abs,min,max} = Math
const TAU=PI*2, RAD=PI/180
const clamp=(x,a,b)=>max(a,min(x,b))
const number=(v,d,a,b)=>Number.isFinite(v)?clamp(v,a,b):d
const scale=(a,n)=>[a[0]*n,a[1]*n,a[2]*n]
const plus=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]]
const minus=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]]
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
const normalize=a=>scale(a,1/(Math.hypot(...a)||1))
const FIX=0, WHEEL=1, CRANK=2, ROD=3, PISTON=4, CRANK_PIN=5, WRIST=6, JACKET=7
const steel=[.67,.72,.77,1], light=[.94,.95,.96,1], iron=[.34,.39,.45,.87],
  dark=[.17,.205,.25,.8], black=[.068,.076,.09,.44], brass=[.9,.63,.32,.96],
  red=[1,1,1,-1], inset=[.48,.48,.48,-1]
const rgb = c => {
  const n = parseInt(/^#[0-9a-f]{6}$/i.test(c)?c.slice(1):'e64430',16)
  return [(n>>16)/255,((n>>8)&255)/255,(n&255)/255]
}

// Take only triangle geometry, object/group names and `usemtl` names from
// OBJ. Files are never executed. Textures and remote references are ignored.
// `library` is the result of parseMTL for the OBJ's companion .mtl file.
//
// Any mesh may carry `parts: [{name, start, end}]`, where start and end
// index `indices` (multiples of 3, end exclusive). A name may repeat across
// several ranges. Callouts anchor to these names, whatever the importer.
// `materials` optionally holds one [r,g,b,metal] per triangle, or null for
// the clip's accent colour. Entries may be shared between triangles.
export function parseOBJ(text,library) {
  if(typeof text!=='string'||text.length>8*1024*1024) throw Error('Use a text OBJ up to 8 MiB.')
  const vertices=[], indices=[], parts=[], materials=[]
  let name='', material=null, colored=false
  for (const raw of text.split(/\r?\n/)) {
    const line=raw.split('#',1)[0].trim()
    if(/^[og](\s|$)/.test(line)){name=partName(line.slice(1));continue}
    if(/^usemtl(\s|$)/.test(line)){material=library?.get(line.slice(6).trim())||null;continue}
    if(!/^(v|f)\s/.test(line)) continue
    const [key,...args]=line.split(/\s+/)
    if(key==='v'){
      const xyz=args.slice(0,3).map(Number)
      if(xyz.length!==3||xyz.some(x=>!Number.isFinite(x)||abs(x)>1e12)) throw Error('Invalid OBJ coordinates.')
      vertices.push(...xyz)
      if(vertices.length>300000) throw Error('Use a model with at most 100,000 vertices.')
    }else{
      if(args.length<3||args.length>512) throw Error('Use triangulated or simple convex OBJ faces.')
      const face=args.map(token=>{
        const v=Number(token.split('/',1)[0])
        if(!Number.isInteger(v)||v===0) throw Error('Invalid OBJ index.')
        return v<0?vertices.length/3+v:v-1
      })
      const start=indices.length
      for(let i=2;i<face.length;i++){
        indices.push(face[0],face[i-1],face[i])
        materials.push(material)
      }
      colored||=!!material
      if(indices.length>300000) throw Error('Use a model with at most 100,000 triangles.')
      const last=parts.at(-1)
      if(last?.name===name&&last.end===start) last.end=indices.length
      else if(name&&parts.length<4096) parts.push({name,start,end:indices.length})
    }
  }
  if(!indices.length||indices.some(i=>i<0||i>=vertices.length/3)) throw Error('OBJ contains missing vertices or faces.')
  const mesh={vertices,indices}
  if(parts.length) mesh.parts=parts
  if(colored) mesh.materials=materials
  return mesh
}
// Diffuse colour (Kd) and the PBR metallic extension (Pm) of each material.
// Kd is used as display colour, as most exporters write it.
export function parseMTL(text){
  if(typeof text!=='string'||text.length>1024*1024) throw Error('Use a text MTL up to 1 MiB.')
  const library=new Map()
  let m=null
  for(const raw of text.split(/\r?\n/)){
    const line=raw.split('#',1)[0].trim()
    const [key,...args]=line.split(/\s+/)
    if(key==='newmtl'){
      m=[.8,.8,.8,PLASTIC]
      if(library.size<4096) library.set(line.slice(6).trim(),m)
      continue
    }
    if(!m) continue
    const values=args.map(Number)
    if(key==='Kd'&&values.length&&values.length<=3&&values.every(Number.isFinite)){
      for(let i=0;i<3;i++) m[i]=clamp(values[i]??values[0],0,1)
    }else if(key==='Pm'&&Number.isFinite(values[0])) m[3]=surfaceFinish(values[0],.5)
  }
  return library
}
// Mix of studio reflection in the shaders' material alpha: plastics stay
// matte, polished metals pick up the light panels.
const PLASTIC=.16
export const surfaceFinish=(metal,rough)=>PLASTIC+.55*clamp(metal,0,1)*(1-.6*clamp(rough,0,1))
export function partName(s){
  return s.replace(/[\u0000-\u001f\u007f]/g,'').replace(/\s+/g,' ').trim().slice(0,120)
}
function bounds(v){
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity]
  for(let i=0;i<v.length;i++) {
    lo[i%3]=min(lo[i%3],v[i]);hi[i%3]=max(hi[i%3],v[i])
  }
  return {center:scale(plus(lo,hi),.5), size:116/(Math.hypot(...minus(hi,lo))||1)}
}

function geometry(radius,rod,mesh,draft) {
  const data=[]
  let group=FIX
  function push(p,n,m) {
    data.push(p[0],p[1],p[2],n[0],n[1],n[2],m[0],m[1],m[2],m[3],group)
  }
  function tri(a,b,c,m) {
    const n=normalize(cross(minus(b,a),minus(c,a)))
    push(a,n,m);push(b,n,m);push(c,n,m)
  }
  function quad(a,b,c,d,m) {
    const n=normalize(cross(minus(b,a),minus(c,a)))
    push(a,n,m);push(b,n,m);push(c,n,m)
    push(c,n,m);push(d,n,m);push(a,n,m)
  }
  if(mesh){
    // CAD imports carry typed arrays, vertex normals and triangle colours.
    const {vertices:v,indices:f,normals:nv,colors}=mesh
    const list=a=>Array.isArray(a)||a instanceof Float32Array||a instanceof Uint32Array
    const limit=mesh.format==='step'?1800000:300000
    if(!list(v)||!list(f)||v.length>limit||f.length>limit||
      !v.length||v.length%3||!f.length||f.length%3||v.some(t=>!Number.isFinite(t)||abs(t)>1e12)||
      f.some(t=>!Number.isInteger(t)||t<0||t>=v.length/3)||nv&&nv.length!==v.length||
      colors&&colors.length!==f.length) throw Error('Invalid model data.')
    const {center,size}=bounds(v)
    const pt=i=>[(v[3*i]-center[0])*size,(v[3*i+1]-center[1])*size,(v[3*i+2]-center[2])*size]
    if(!nv&&!colors){
      for(let i=0;i<f.length;i+=3){
        group=mesh.groups?.[i/3]||FIX
        tri(pt(f[i]),pt(f[i+1]),pt(f[i+2]),mesh.materials?.[i/3]||red)
      }
      return new Float32Array(data)
    }
    const out=new Float32Array(f.length*11)
    for(let i=0,o=0;i<f.length;i+=3){
      const a=pt(f[i]),b=pt(f[i+1]),c=pt(f[i+2])
      const flat=normalize(cross(minus(b,a),minus(c,a)))
      const m=colors&&colors[i]>=0?[colors[i],colors[i+1],colors[i+2],.3]:mesh.materials?.[i/3]||red
      for(const [k,p] of [a,b,c].entries()){
        const j=3*f[i+k],n=nv&&(nv[j]||nv[j+1]||nv[j+2])?[nv[j],nv[j+1],nv[j+2]]:flat
        out.set(p,o);out.set(n,o+3);out.set(m,o+6);out[o+10]=mesh.groups?.[i/3]||FIX
        o+=11
      }
    }
    return out
  }

  // Closed surface of revolution with square or bevelled shoulders.
  // Axial pieces use local Z. The piston and sleeve run along local X.
  function ring(cx,cy,z0,z1,r,inner,bevel,m,sides=72,axisX=false,open=0) {
    const flat=sides<=12
    if(draft&&!flat) sides=min(sides,max(10,Math.ceil(sqrt(r)*8*(1-open/PI))))
    const b=draft&&bevel<.23?0:min(bevel,(z1-z0)*.46,(r-inner)*.46)
    const path=!inner&&b?[[r-b,z0],[r,z0+b],[r,z1-b],[r-b,z1],[0,z1],[0,z0]]:
      b?[[r-b,z0],[r,z0+b],[r,z1-b],[r-b,z1],[inner+b,z1],
      [inner,z1-b],[inner,z0+b],[inner+b,z0]]:[[r,z0],[r,z1],[inner,z1],[inner,z0]]
    const pos=(p,c,s)=>axisX?[p[1],cy+p[0]*s,cx+p[0]*c]:[cx+p[0]*c,cy+p[0]*s,p[1]]
    for(let k=0;k<sides;k++){
      const a=open+(TAU-open*2)*k/sides, b=open+(TAU-open*2)*(k+1)/sides
      const ca=cos(a),sa=sin(a),cb=cos(b),sb=sin(b)
      for(let j=0;j<path.length;j++){
        const p=path[j],q=path[(j+1)%path.length]
        if(!p[0]&&!q[0]) continue
        const A=pos(p,ca,sa),B=pos(p,cb,sb),C=pos(q,cb,sb),D=pos(q,ca,sa)
        if(flat){
          if(p[0]) tri(A,B,C,m)
          if(q[0]) tri(C,D,A,m)
          continue
        }
        const dr=q[1]-p[1],dz=p[0]-q[0],il=1/(sqrt(dr*dr+dz*dz)||1)
        const normal=(c,s)=>scale(axisX?[dz,dr*s,dr*c]:[dr*c,dr*s,dz],il)
        const na=normal(ca,sa),nb=normal(cb,sb)
        if(p[0]){push(A,na,m);push(B,nb,m);push(C,nb,m)}
        if(q[0]){push(C,nb,m);push(D,na,m);push(A,na,m)}
      }
    }
    if(open) for(const az of [open,-open]){
      const end=path.map(p=>pos(p,cos(az),sin(az)))
      if(az>0) end.reverse()
      for(let i=2;i<end.length;i++) tri(end[0],end[i-1],end[i],steel)
    }
  }

  // A bevelled extrusion from a convex profile. Profiles used here
  // have radial or rectangular symmetry about their mechanical centre.
  function bar(x,y,w,h,z0,z1,m,a=0,round=0,b=.3){
    const co=cos(a),si=sin(a)
    const edge=(z,inset)=>{
      const dx=w*.5-inset,dy=h*.5-inset
      const r=clamp(round-inset,0,min(dx,dy)),points=[]
      for(let j=0;j<4;j++) {
        const xx=j===0||j===3?dx-r:r-dx,yy=j<2?dy-r:r-dy
        const n=round?(draft?3:5):0
        for(let k=0;k<=n;k++) {
          const ang=(j+k/(n||1))*PI/2
          const u=xx+r*cos(ang),v=yy+r*sin(ang)
          points.push([x+co*u-si*v,y+si*u+co*v,z])
        }
      }
      return points
    }
    b=min(b,(z1-z0)*.4,min(w,h)*.4)
    const strips=b?[edge(z0,b),edge(z0+b,0),edge(z1-b,0),edge(z1,b)]:[edge(z0,0),edge(z1,0)]
    const base=strips[0],top=strips[strips.length-1]
    for(let i=0;i<base.length;i++){
      const j=(i+1)%base.length
      tri([x,y,z0],base[j],base[i],m)
      tri([x,y,z1],top[i],top[j],m)
      for(let k=1;k<strips.length;k++) quad(strips[k-1][i],strips[k-1][j],strips[k][j],strips[k][i],m)
    }
  }
  function bolt(x,y,z,s){
    ring(x,y,z,z+s*.25,s,0,.2,black,24)
    ring(x,y,z+s*.2,z+s*.69,s*.87,s*.44,s*.08,steel,6)
    ring(x,y,z+s*.23,z+s*.48,s*.52,0,0,black,12)
  }
  group=WHEEL
  const R=max(62,radius+22)
  ring(0,0,-36,-10,R,R-11,1.25,iron,100)
  ring(0,0,-36.8,-33.5,R+.5,R-8,.55,steel,100)
  ring(0,0,-14,-9,R+.55,R-10,.6,light,100)
  ring(0,0,-9.6,-8.65,R-.85,R-2.4,.1,steel,100)
  ring(0,0,-10,-8.96,R-3.1,R-8.9,0,dark,100)
  for(let n=0;n<2;n++){
    const z=-30+n*9
    ring(0,0,z,z+4.2,R+.22,R-1,.24,black,100)
    ring(0,0,z+.4,z+3.8,R+.36,R-1,.26,red,100)
  }
  for(let i=0;i<60;i++){
    const a=TAU*i/60,s=i%5?2.6:4.9
    bar(cos(a)*(R-4-s*.5),sin(a)*(R-4-s*.5),s,.83,-9.1,-8.7,i%5?steel:light,a,0,0)
  }
  for(let i=0;i<8;i++){
    const a=TAU*i/8
    bar(cos(a)*R*.55,sin(a)*R*.55,R*.7,12,-32,-14,iron,a,2,1.1)
    bar(cos(a)*R*.56,sin(a)*R*.56,R*.47,5.6,-15,-13.8,dark,a,2,.4)
    bolt(cos(a)*(R-13),sin(a)*(R-13),-14.5,3.5)
  }
  ring(0,0,-38,-10,21,0,1.6,iron)
  ring(0,0,-39,-8.5,15,0,.8,steel)
  ring(0,0,-44,-37,11,.1,.4,dark,36)
  group=CRANK
  ring(0,0,-13,2,14,0,1,iron,48)
  bar(radius*.5,0,radius+20,18,-7,2.5,red,0,8,1)
  bar(-19,0,25,38,-7,1.9,dark,0,7,1)
  for(const y of [-10,10]) bolt(-21,y,1.8,4.2)
  ring(0,0,1.5,4,11,0,.7,steel,48)
  bolt(0,0,4,8)
  ring(radius,0,-6,4,12,0,.95,red,48)
  group=ROD
  bar(rod*.5,0,rod,14,5.1,16.9,red,0,3,1.2)
  for(const y of [-6.3,6.3]) bar(rod*.5,y,rod-15,3.1,4,18,red,0,1.1,.55)
  for(const z of [4.83,16.85]) {
    bar(rod*.5,0,rod-32,7.7,z,z+.3,inset,0,3,.1)
    bar(rod*.5,0,rod-36,5.1,z-.05,z+.37,red,0,2,.1)
  }
  for(const [x,r] of [[0,16.7],[rod,12]]){
    ring(x,0,3.9,18.1,r,r*.55,1.3,red)
    ring(x,0,3.6,18.5,r*.76,r*.51,.6,brass,48)
    ring(x,0,3.4,18.7,r*.63,r*.36,.4,black,48)
  }
  group=CRANK_PIN
  ring(0,0,2,20,8.5,0,.5,steel,48)
  ring(0,0,19.5,21.7,9.6,0,.5,light,48)
  bolt(0,0,21.58,7.1)
  group=PISTON
  const piston=(x0,x1,r,ri,b,m)=>ring(0,0,x0,x1,r,ri,b,m,80,true)
  // Split the skirt at the top to expose the working wrist bearing.
  ring(0,0,-22,11,30,26,.8,steel,72,true,1.04)
  piston(11,33,29.9,0,1.5,steel)
  piston(12.5,16.5,30.24,27,.2,iron)
  for(const x of [13,19,24.5]){
    piston(x,x+3,30.48,27,.3,black)
    piston(x+.55,x+2.45,30.55,27,.26,iron)
  }
  piston(29,33.5,30.25,23,.64,light)
  piston(33.4,33.7,22,17,.08,iron)
  ring(0,0,-27,-8,13.5,7,1.1,iron,48)
  ring(0,0,8,29.5,13.5,7,1.1,steel,48)
  ring(0,0,29.3,30.5,10,6.5,.5,dark,48)
  group=WRIST
  ring(0,0,-27,30.9,6.92,0,.46,light,48)
  ring(0,0,30,31.4,5.45,3.2,.21,iron,48)
  ring(0,0,30.9,31.3,3.24,0,.14,black,36)
  group=JACKET
  const start=max(R+3,rod-radius-29),end=rod+radius+41
  const jacket=(a,b,r,m,bevel=.5)=>ring(0,0,a,b,r,36.55,bevel,m,48,true,1.335)
  ring(0,0,start,end,37,31.2,.56,iron,64,true,1.34)
  for(let i=0;i<12;i++){
    const x=start+8+(end-start-15)*i/12
    jacket(x,x+3.4,40.8,dark)
  }
  for (const x of [start,end-5]) jacket(x-.3,x+5.3,42,steel,.85)
  jacket(end-9,end-6,39,red)
  return new Float32Array(data)
}

function frame(w,h,time,p) {
  const radius=number(p.radius,36,20,50), rod=number(p.rod,130,100,170)
  const explode=number(p.explode,0,0,1), zoom=number(p.zoom,1,.5,2)
  const angle=(number(p.rotation,0,-36000,36000)*RAD+TAU*time*number(p.speed,.35,-2,2))%TAU
  const az=-number(p.orbit,-20,-36000,36000)*RAD+(p.mesh?angle:0), el=number(p.tilt,14,-70,70)*RAD
  const eye=[sin(az)*cos(el),sin(el),cos(az)*cos(el)]
  let right=[cos(az),0,-sin(az)],up=cross(eye,right)
  if(h>w&&!p.mesh) [right,up]=[scale(up,-1),right]

  const a=angle+PI*.59, x=radius*cos(a), y=radius*sin(a)
  const travel=sqrt(rod*rod-y*y), piston=x+travel
  const transforms=new Float32Array(8*16)
  function body(i,x=0,y=0,z=0,ang=0){
    const c=cos(ang),s=sin(ang)
    transforms.set([c,s,0,0,-s,c,0,0,0,0,1,0,x,y,z,1],16*i)
  }
  body(FIX)
  body(WHEEL,0,0,-50*explode,a)
  body(CRANK,0,0,-15*explode,a)
  body(ROD,x,y,38*explode,atan2(-y,travel))
  body(PISTON,piston+22*explode,0,11)
  body(CRANK_PIN,x,y,88*explode,a)
  body(WRIST,piston+22*explode,0,11+75*explode)
  body(JACKET,51*explode,0,11-32*explode)

  if(p.mesh?.motions){
    for(const [i,m] of p.mesh.motions.entries()){
      const spin=TAU*m.spin*time
      const x=m.x*(1-cos(spin))+m.y*sin(spin)
      const y=m.y*(1-cos(spin))-m.x*sin(spin)
      body(i+1,x,y,m.dz*explode,spin)
    }
  }
  // Bound the swept volume, not the current pose. This avoids camera
  // breathing as the crank travels and keeps both aspect ratios framed.
  const R=max(62,radius+22)
  const left=-R, end=rod+radius+42+51*explode
  const center=p.mesh?[0,0,0]:[(left+end)*.5,0,-4]
  const half=p.mesh?58:(end-left)*.5
  const major=p.mesh?min(w,h)*.82:min(max(w,h)*(h>w?.78:.87),min(w,h)*1.56)
  const k=major*.5/half*zoom
  const light=normalize(plus(scale(right,-.72),plus(scale(up,1.28),scale(eye,1.04))))
  const axis=normalize(cross(up,light)), vertical=cross(light,axis)
  const toMatrix=(x,y,z)=>[...x,...y,...z]
  return {mesh:p.mesh,radius,rod,right,up,eye,center,transforms,k,w,h,
    accent:rgb(p.color),light,view:toMatrix(right,up,eye),sun:toMatrix(axis,vertical,light),extent:half+54}
}

const vertex=`#version 300 es
layout(location=0) in vec3 pos;
layout(location=1) in vec3 normal;
layout(location=2) in vec4 surface;
layout(location=3) in float part;
uniform mat4 body[8];
uniform mat3 view,sun;
uniform vec3 center;
uniform vec2 proj;
uniform float extent;
out vec3 P,N,shadow;
out vec4 mat;
void main(){
  mat4 t=body[int(part)];
  P=(t*vec4(pos,1.)).xyz-center;
  N=mat3(t)*normal;
  mat=surface;
  vec3 cam=P*view;
  vec3 q=P*sun;
  vec3 sc=q*vec3(1./extent,1./extent,-1./320.);
  shadow=sc*.5+.5;
  #ifdef DEPTH
    gl_Position=vec4(sc,1.);
  #else
    float z=1.-cam.z*.00057;
    gl_Position=vec4(cam.xy*proj+vec2(0.,.056)*z,-cam.z/340.,z);
  #endif
}`
const paint=`#version 300 es
precision highp float;
precision highp sampler2DShadow;
uniform sampler2DShadow map;
uniform vec3 accent;
uniform mat3 view,sun;
in vec3 P,N,shadow;
in vec4 mat;
out vec4 pixel;
float coat(vec3 d, vec3 axis, float sharp){
  return pow(max(dot(d,normalize(axis)),0.),sharp);
}
void main(){
  vec3 v=normalize(view[2]-P*.00057);
  vec3 n=normalize(N);
  if(dot(n,v)<0.) n=-n;
  vec3 r=reflect(-v,n)*view;
  vec3 l=sun[2];
  float ndl=max(0.,dot(l,n));
  float bias=.00074+.0017*(1.-ndl);
  vec3 sampleAt=shadow-vec3(0.,0.,bias);
  float shade=.25*(texture(map,sampleAt+vec3(.00083,.00083,0.))
                 +texture(map,sampleAt+vec3(-.00083,-.00083,0.))
                 +texture(map,sampleAt+vec3(-.00083,.00083,0.))
                 +texture(map,sampleAt+vec3(.00083,-.00083,0.)));
  float grazing=pow(1.-abs(dot(n,v)),3.);
  float horizon=smoothstep(-.57,.98,r.y);
  float sweep=exp(-70.*pow(abs(r.y-.31+.17*r.x),2.));
  float rim=coat(r,vec3(.76,.36,-.39),12.);
  float key=coat(r,vec3(-.56,.84,.55),8.);
  float strip=smoothstep(.67,.78,r.x)*(1.-smoothstep(.53,.9,abs(r.y)));
  float soft=exp(-90.*pow(abs(r.y+.70-.15*r.x),2.))*.55;
  float cool=coat(r,vec3(-.65,-.14,-.74),18.);
  vec3 studio=vec3(.15,.17,.22)+vec3(.61,.63,.67)*horizon;
  studio+=vec3(.98,1.02,1.12)*(sweep*.63+soft+strip*.64+cool*.85);
  studio+=vec3(1.36,1.29,1.16)*(key*1.24+rim*.81);
  bool enamel=mat.a<0.;
  vec3 base=enamel?mat.rgb*accent:mat.rgb;
  float occ=.47+.53*shade;
  vec3 diffuse=base*(.45+.57*ndl+.19*dot(n,view[1]));
  vec3 c=mix(diffuse,base*studio,enamel?.34:abs(mat.a)*.84)*occ;
  c+=vec3(1.,.94,.9)*(coat(r,vec3(-.56,.84,.55),68.)*.36+pow(ndl,18.)*.10)*shade;
  c+=vec3(.76,.85,1.)*(.11*rim+.27*grazing+strip*.04)*occ;
  c+=accent*pow(max(0.,dot(n,-view[1])),3.)*.085;
  // Smooth shoulder retains detail in the polar highlights.
  pixel=vec4(min(c,vec3(.77))+.23*(1.-exp(-4.*max(vec3(0.),c-.77))),1.);
}`

function program(g,depth) {
  const p=g.createProgram()
  function stage(type,source) {
    const s=g.createShader(type)
    g.shaderSource(s,source);g.compileShader(s)
    if(!g.getShaderParameter(s,g.COMPILE_STATUS)) throw Error(g.getShaderInfoLog(s))
    g.attachShader(p,s);g.deleteShader(s)
  }
  stage(g.VERTEX_SHADER,depth?vertex.replace('300 es','300 es\n#define DEPTH'):vertex)
  stage(g.FRAGMENT_SHADER,depth?'#version 300 es\nprecision highp float; void main(){}':paint)
  g.linkProgram(p)
  if(!g.getProgramParameter(p,g.LINK_STATUS)) throw Error(g.getProgramInfoLog(p))
  const u={p}
  for(const k of ['body[0]','view','sun','center','extent','proj','accent','map']) u[k]=g.getUniformLocation(p,k)
  return u
}

function gpu(canvas) {
  const g=canvas.getContext('webgl2',{alpha:true,antialias:true,premultipliedAlpha:true,depth:true,failIfMajorPerformanceCaveat:true})
  if(!g) return null
  // Some Chromium builds expose software GL even with the caveat flag set.
  // A direct z-buffer avoids software shader compilation and GPU readbacks.
  const info=g.getExtension('WEBGL_debug_renderer_info')
  if(info&&/SwiftShader|llvmpipe|softpipe|Software Rasterizer/i.test(g.getParameter(info.UNMASKED_RENDERER_WEBGL))) return null
  const main=program(g,false),depth=program(g,true)
  const zmap=g.createTexture(),fbo=g.createFramebuffer()
  g.bindTexture(g.TEXTURE_2D,zmap)
  g.texImage2D(g.TEXTURE_2D,0,g.DEPTH_COMPONENT24,1024,1024,0,g.DEPTH_COMPONENT,g.UNSIGNED_INT,null)
  for(const [key,value] of [[g.TEXTURE_MIN_FILTER,g.LINEAR],[g.TEXTURE_MAG_FILTER,g.LINEAR],
    [g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE],[g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE],
    [g.TEXTURE_COMPARE_MODE,g.COMPARE_REF_TO_TEXTURE],[g.TEXTURE_COMPARE_FUNC,g.LEQUAL]]){
    g.texParameteri(g.TEXTURE_2D,key,value)
  }
  g.bindFramebuffer(g.FRAMEBUFFER,fbo)
  g.framebufferTexture2D(g.FRAMEBUFFER,g.DEPTH_ATTACHMENT,g.TEXTURE_2D,zmap,0)
  g.drawBuffers([g.NONE]);g.readBuffer(g.NONE)
  if(g.checkFramebufferStatus(g.FRAMEBUFFER)!==g.FRAMEBUFFER_COMPLETE) return null
  g.bindFramebuffer(g.FRAMEBUFFER,null)
  g.enable(g.DEPTH_TEST)
  const vbo=g.createBuffer()
  g.bindBuffer(g.ARRAY_BUFFER,vbo)
  let offset=0
  for(const [idx,n] of [3,3,4,1].entries()){
    g.enableVertexAttribArray(idx)
    g.vertexAttribPointer(idx,n,g.FLOAT,false,44,offset*4)
    offset+=n
  }
  let previous
  return (ctx,f,verts)=>{
    if(g.isContextLost()) return false
    const {w,h,k,center,view,sun,extent,transforms,accent}=f
    if(previous!==verts){
      g.bufferData(g.ARRAY_BUFFER,verts,g.STATIC_DRAW)
      previous=verts
    }
    // Keep one GL context for every preview and export target in this realm.
    // Smaller viewports sample only the region rendered on this frame.
    if(canvas.width<w) canvas.width=w
    if(canvas.height<h) canvas.height=h
    for(const u of [depth,main]){
      const shadow=u===depth
      g.bindFramebuffer(g.FRAMEBUFFER,shadow?fbo:null)
      g.bindTexture(g.TEXTURE_2D,shadow?null:zmap)
      g.viewport(0,0,shadow?1024:w,shadow?1024:h)
      g.clear(g.COLOR_BUFFER_BIT|g.DEPTH_BUFFER_BIT)
      g.useProgram(u.p)
      g.uniformMatrix4fv(u['body[0]'],false,transforms)
      g.uniformMatrix3fv(u.sun,false,sun)
      g.uniform3fv(u.center,center)
      g.uniform1f(u.extent,extent)
      if(!shadow){
        g.uniformMatrix3fv(u.view,false,view)
        g.uniform3fv(u.accent,accent)
        g.uniform2f(u.proj,k*2/w,k*2/h)
        g.uniform1i(u.map,0)
      }
      g.drawArrays(g.TRIANGLES,0,verts.length/11)
    }
    ctx.drawImage(canvas,0,canvas.height-h,w,h,0,0,w,h)
    return true
  }
}

// Use the same virtual light panels on CPU. Tabulate them once on a sphere
// in camera space, then interpolate colours along the curved metal surfaces.
function lightTable(){
  const data=new Float32Array(129*129*6)
  const step=x=>clamp(x,0,1)**2*(3-2*clamp(x,0,1))
  for(let y=-64;y<=64;y++)for(let x=-64;x<=64;x++){
    const a=x/64,b=y/64,d=sqrt(max(0,1-a*a-b*b))
    const rx=2*a*d,ry=2*b*d,rz=2*d*d-1
    const coat=(u,v,w,k)=>max(0,(rx*u+ry*v+rz*w)/Math.hypot(u,v,w))**k
    const ndl=max(0,-.40*a+.71*b+.58*d)
    const horizon=step((ry+.57)/1.55)
    const rim=coat(.76,.36,-.39,12),key=coat(-.56,.84,.55,8)
    const strip=step((rx-.67)/.11)*(1-step((abs(ry)-.53)/.37))
    const cold=Math.exp(-70*(ry-.31+.17*rx)**2)*.63+Math.exp(-90*(ry+.70-.15*rx)**2)*.55
        +strip*.64+coat(-.65,-.14,-.74,18)*.85
    const warm=key*1.24+rim*.81
    const i=((y+64)*129+x+64)*6
    data[i]=.45+.57*ndl+.19*b
    data[i+1]=.15+.61*horizon+.98*cold+1.36*warm
    data[i+2]=.17+.63*horizon+1.02*cold+1.29*warm
    data[i+3]=.22+.67*horizon+1.12*cold+1.16*warm
    data[i+4]=.11*rim+.27*(1-d)**3+strip*.04
    data[i+5]=coat(-.56,.84,.55,68)*.36+ndl**18*.10
  }
  return data
}

function raster(w,h) {
  const canvas=surface()
  canvas.width=w;canvas.height=h
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  ctx.drawImage(backdrop(w,h),0,0)
  const pixels=ctx.getImageData(0,0,w,h)
  return {canvas,ctx,pixels,background:pixels.data.slice(),zbuf:new Float32Array(w*h)}
}

// Direct scan-line z-buffer for browsers without hardware acceleration.
// All built-in surfaces are closed. Two-sided faces on user models are
// allowed, since OBJ files may have inconsistent or unknown winding.
function software() {
  const panels=lightTable(),xy=new Float64Array(9)
  const buffers=new Map()
  const tone=x=>x<=.77?x*255:255-58.65/(1+5*(x-.77))
  return (dest,f,v,fullFrame,backdrop)=>{
    const {w,h,transforms:t,center,right,up,eye,k,accent,mesh}=f
    const {canvas,ctx,pixels,background,zbuf}=cached(buffers,w+'x'+h,()=>raster(w,h))
    const buf=pixels.data
    if(backdrop)buf.set(background)
    else buf.fill(0)
    zbuf.fill(-Infinity)
    for(let j=0;j<v.length;j+=33){
      const b=16*v[j+10],c=t[b],s=t[b+1]
      const nx=c*v[j+3]-s*v[j+4],ny=s*v[j+3]+c*v[j+4],nz=v[j+5]
      const facing=eye[0]*nx+eye[1]*ny+eye[2]*nz
      if(!mesh&&facing<-.14) continue
      for(let n=0;n<3;n++){
        const a=j+11*n
        const x=c*v[a]-s*v[a+1]+t[b+12]-center[0]
        const y=s*v[a]+c*v[a+1]+t[b+13]-center[1]
        const z=v[a+2]+t[b+14]-center[2]
        const depth=eye[0]*x+eye[1]*y+eye[2]*z,inv=1/(1-depth*.00057)
        xy[3*n]=w*.5+k*inv*(right[0]*x+right[1]*y+right[2]*z)
        xy[3*n+1]=h*.472-k*inv*(up[0]*x+up[1]*y+up[2]*z)
        xy[3*n+2]=depth*inv
      }
      let i0=0,i1=3,i2=6
      if(xy[1]>xy[4]){i0=3;i1=0}
      if(xy[i1+1]>xy[7]){i2=i1;i1=6}
      if(xy[i0+1]>xy[i1+1]){const tmp=i0;i0=i1;i1=tmp}
      const x=xy[i0],y=xy[i0+1],z=xy[i0+2]
      const mid=xy[i1+1],end=xy[i2+1]
      const top=max(0,Math.ceil(y)),bottom=min(h,Math.ceil(end))
      if(top>=bottom) continue
      const u=xy[i1]-x,dy=mid-y,q=xy[i2]-x,r=end-y
      const area=u*r-dy*q
      if(abs(area)<.001) continue
      const slope=q/r,first=dy?u/dy:0,last=end>mid?(q-u)/(end-mid):0
      const z1=xy[i1+2]-z,z2=xy[i2+2]-z
      const dzdx=(z1*r-z2*dy)/area,dzdy=(u*z2-q*z1)/area

      const face=mesh&&facing<0?-64:64
      const panel=((64+Math.round((up[0]*nx+up[1]*ny+up[2]*nz)*face))*129
                     +64+Math.round((right[0]*nx+right[1]*ny+right[2]*nz)*face))*6
      const enamel=v[j+9]<0, metal=enamel?.34:v[j+9]*.84
      const rr=v[j+6]*(enamel?accent[0]:1),gg=v[j+7]*(enamel?accent[1]:1),bb=v[j+8]*(enamel?accent[2]:1)
      const d=panels[panel]*(1-metal),rim=panels[panel+4],key=panels[panel+5]
      const rc=tone(rr*(d+metal*panels[panel+1])+.76*rim+key)
      const gc=tone(gg*(d+metal*panels[panel+2])+.85*rim+.94*key)
      const bc=tone(bb*(d+metal*panels[panel+3])+rim+.90*key)
      let dx=0,by=0,fr=0,fg=0,fb=0,offset=0
      // A strip has only two normals, shared by opposing vertex pairs.
      if(v[j+3]!==v[j+14]||v[j+4]!==v[j+15]||v[j+5]!==v[j+16]){
        const ax=c*v[j+14]-s*v[j+15],ay=s*v[j+14]+c*v[j+15],az=v[j+16]
        const index=((64+Math.round((up[0]*ax+up[1]*ay+up[2]*az)*face))*129
                       +64+Math.round((right[0]*ax+right[1]*ay+right[2]*az)*face))*6
        const dk=panels[index]*(1-metal),r=panels[index+4],k=panels[index+5]
        fr=tone(rr*(dk+metal*panels[index+1])+.76*r+k)-rc
        fg=tone(gg*(dk+metal*panels[index+2])+.85*r+.94*k)-gc
        fb=tone(bb*(dk+metal*panels[index+3])+r+.90*k)-bc
        const z0=xy[4]-xy[1],z1=xy[7]-xy[1],x0=xy[3]-xy[0],x1=xy[6]-xy[0]
        const inv=1/(x0*z1-z0*x1)
        dx=(z1-z0)*inv;by=(x0-x1)*inv
        offset=(x-xy[0])*dx+(y-xy[1])*by
      }
      for(let row=top;row<bottom;row++){
        const left=x+(row-y)*slope
        const right=row<mid?x+(row-y)*first:xy[i1]+(row-mid)*last
        const start=max(0,Math.ceil(min(left,right))),stop=min(w,Math.ceil(max(left,right)))
        const base=row*w
        let depth=z+dzdx*(start-x)+dzdy*(row-y)
        let fade=offset+dx*(start-x)+by*(row-y)
        for(let i=base+start;i<base+stop;i++,depth+=dzdx,fade+=dx){
          if(depth<=zbuf[i]) continue
          zbuf[i]=depth
          buf[4*i]=rc+fr*fade;buf[4*i+1]=gc+fg*fade;buf[4*i+2]=bc+fb*fade;buf[4*i+3]=255
        }
      }
    }
    // putImageData bypasses transforms and compositing. Opt in only for an
    // unclipped, opaque full-frame draw to avoid an intermediate canvas
    // copy and deferred readback during software encoding.
    if(fullFrame&&backdrop&&dest.globalAlpha===1&&dest.globalCompositeOperation==='source-over'&&
       (!dest.filter||dest.filter==='none')&&dest.getTransform().isIdentity){
      dest.putImageData(pixels,0,0)
      return
    }
    ctx.putImageData(pixels,0,0)
    dest.drawImage(canvas,0,0)
  }
}
function surface(){
  return typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(1,1):document.createElement('canvas')
}
function backdrop(w,h){
  const c=surface()
  c.width=w;c.height=h
  const g=c.getContext('2d')
  const gradient=g.createRadialGradient(w*.45,h*.3,0,w*.54,h*.47,max(w,h)*.69)
  gradient.addColorStop(0,'#303741')
  gradient.addColorStop(.49,'#191e26')
  gradient.addColorStop(1,'#07090d')
  g.fillStyle=gradient;g.fillRect(0,0,w,h)
  const step=max(w,h)/32
  for(let i=-16;i<=16;i++){
    const x=Math.round(w*.5+i*step),y=Math.round(h*.5+i*step)
    g.fillStyle=i%4===0?'#9baabd12':'#9baabd08'
    g.fillRect(x,0,1,h);g.fillRect(0,y,w,1)
  }
  g.translate(w*.5,h*.858)
  g.scale(w*.47,h*.058)
  const shade=g.createRadialGradient(0,0,0,0,0,1)
  shade.addColorStop(0,'rgba(0,0,0,.69)');shade.addColorStop(1,'rgba(0,0,0,0)')
  g.fillStyle=shade;g.fillRect(-1,-1,2,2)
  return c
}
// Bounded caches cover a preview and a simultaneous export in one realm.
function cached(map,key,make) {
  if(map.has(key)) return map.get(key)
  const value=make()
  if(map.size>=2) map.delete(map.keys().next().value)
  map.set(key,value)
  return value
}
const shapes=new Map(),backgrounds=new Map()
// `paint: 'accent'` draws an imported mesh in the accent colour instead of
// its own materials. The copy keeps the geometry cache keyed per look.
const plainMeshes=new WeakMap()
function painted(p){
  if(p.paint!=='accent'||!p.mesh?.materials) return p
  if(!plainMeshes.has(p.mesh)){
    const {materials,...plain}=p.mesh
    plainMeshes.set(p.mesh,plain)
  }
  return {...p,mesh:plainMeshes.get(p.mesh)}
}
let useGL,drawGPU,drawCPU,composite,resolveDesign,accelerator
export function setDesignResolver(fn){resolveDesign=fn}
export function modelBackend(){return accelerator?.name||(useGL?'WebGL 2':useGL===false?'CPU':'Detecting renderer')}
export function setAccelerator(renderer){accelerator=renderer}

// Offscreen WebGPU rendering is also used by explicit buffer exports.
// Browser preview keeps the direct presentation path when supported.
export async function modelPixels(w,h,seconds,params={}){
  if(!accelerator?.readback)return null
  if(params.design&&resolveDesign)params={...params,mesh:resolveDesign(params.design)}
  const f=frame(w,h,seconds,painted(params))
  const key=f.mesh||[f.radius,f.rod,true].join(':')
  const vertices=cached(shapes,key,()=>geometry(f.radius,f.rod,f.mesh,false))
  try{return await accelerator.readback(f,vertices)}
  catch(error){
    console.warn('GPU readback unavailable. Using the normal renderer.',error)
    return null
  }
}
let overlay
// Readback pixels hold only the model, on transparent pixels.
export function paintPixels(ctx,data){
  const {width:w,height:h}=data
  overlay??=surface()
  if(overlay.width!==w)overlay.width=w
  if(overlay.height!==h)overlay.height=h
  overlay.getContext('2d').putImageData(data,0,0)
  ctx.drawImage(overlay,0,0)
}
export function drawBackdrop(ctx,width,height){
  const w=width|0,h=height|0
  if(w>0&&h>0)ctx.drawImage(cached(backgrounds,w+'x'+h,()=>backdrop(w,h)),0,0)
}

// Without the backdrop, only model pixels are painted, so lower layers
// show through and the caller can transform the model on its own.
export function renderModel(ctx,width,height,seconds,params={},fullFrame=false,withBackdrop=true) {
  const w=width|0,h=height|0
  if(w<1||h<1) return
  if(params.design&&resolveDesign)params={...params,mesh:resolveDesign(params.design)}
  if(!accelerator?.draw&&useGL===undefined){
    try{ drawGPU=gpu(surface()); useGL=!!drawGPU }
    catch(e){console.warn('Using CPU model renderer.',e);useGL=false}
  }
  const f=frame(w,h,seconds,painted(params))
  const accelerated=!!accelerator?.draw||useGL
  const key=f.mesh||[f.radius,f.rod,accelerated].join(':')
  const vertices=cached(shapes,key,()=>geometry(f.radius,f.rod,f.mesh,!accelerated))
  if(accelerated){
    // A fade or grade should apply to the clip exactly once, including
    // where the model occludes its backdrop.
    let target=ctx
    if(withBackdrop&&(ctx.globalAlpha!==1||(ctx.filter&&ctx.filter!=='none'))){
      composite??=surface()
      if(composite.width!==w) composite.width=w
      if(composite.height!==h) composite.height=h
      target=composite.getContext('2d')
    }
    if(withBackdrop) drawBackdrop(target,w,h)
    if(accelerator?.draw?accelerator.draw(target,f,vertices):drawGPU(target,f,vertices)){
      if(target!==ctx) ctx.drawImage(composite,0,0)
      return
    }
    if(accelerator?.draw){
      accelerator=null
      return renderModel(ctx,width,height,seconds,params,fullFrame,withBackdrop)
    }
    useGL=false
  }
  drawCPU??=software()
  drawCPU(ctx,f,vertices,fullFrame,withBackdrop)
}

// Named parts in the space the renderers draw: normalized like geometry(),
// moved by the body transform of the part's first triangle, then projected
// with the same perspective. All rays converge on the camera at eye/PERSPECTIVE.
const PERSPECTIVE=.00057
const partCache=new WeakMap()
function partIndex(mesh){
  if(partCache.has(mesh)) return partCache.get(mesh)
  const {vertices:v,indices:f}=mesh,n=f.length/3
  const {center,size}=bounds(v)
  const pos=new Float32Array(v.length)
  for(let i=0;i<v.length;i++) pos[i]=(v[i]-center[i%3])*size
  const names=[],byName=new Map(),owner=new Int32Array(n).fill(-1)
  for(const r of Array.isArray(mesh.parts)?mesh.parts:[]){
    if(typeof r?.name!=='string'||!r.name||!Number.isInteger(r.start)||!Number.isInteger(r.end)||
      r.start%3||r.end%3||r.start<0||r.end>f.length||r.start>=r.end) continue
    let id=byName.get(r.name)
    if(id===undefined){
      id=names.length;byName.set(r.name,id)
      names.push({name:r.name,group:mesh.groups?.[r.start/3]||0,lo:[Infinity,Infinity,Infinity],hi:[-Infinity,-Infinity,-Infinity],ext:[]})
    }
    owner.fill(id,r.start/3,r.end/3)
  }
  // Contiguous runs of one owner and one body, each with a local box.
  const ranges=[]
  for(let t=0;t<n;t++){
    const id=owner[t],group=mesh.groups?.[t]||0,last=ranges.at(-1)
    if(!last||last.id!==id||last.group!==group||last.end!==t)
      ranges.push({id,group,start:t,end:t,lo:[Infinity,Infinity,Infinity],hi:[-Infinity,-Infinity,-Infinity]})
    const r=ranges.at(-1),part=names[id]
    r.end=t+1
    for(let j=0;j<3;j++){
      const k=3*f[3*t+j]
      for(let a=0;a<3;a++){
        const x=pos[k+a]
        r.lo[a]=min(r.lo[a],x);r.hi[a]=max(r.hi[a],x)
        if(!part) continue
        if(x<part.lo[a]){part.lo[a]=x;part.ext[2*a]=k}
        if(x>part.hi[a]){part.hi[a]=x;part.ext[2*a+1]=k}
      }
    }
  }
  for(const part of names){
    part.center=scale(plus(part.lo,part.hi),.5)
    part.samples=[part.center,...new Set(part.ext)].map(k=>Array.isArray(k)?k:[pos[k],pos[k+1],pos[k+2]])
  }
  const index={names,byName,ranges,pos,f,center,size}
  partCache.set(mesh,index)
  return index
}
function partScene(w,h,seconds,params){
  if(params.design&&resolveDesign) params={...params,mesh:resolveDesign(params.design)}
  if(!params.mesh?.parts) return null
  return {f:frame(w,h,seconds,params),index:partIndex(params.mesh)}
}
function toWorld(f,group,l){
  const t=f.transforms,b=16*group,c=t[b],s=t[b+1]
  return [c*l[0]-s*l[1]+t[b+12]-f.center[0],s*l[0]+c*l[1]+t[b+13]-f.center[1],l[2]+t[b+14]-f.center[2]]
}
function toScreen(f,p){
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
  const inv=1/(1-dot(f.eye,p)*PERSPECTIVE)
  return [f.w*.5+f.k*inv*dot(f.right,p),f.h*.472-f.k*inv*dot(f.up,p)]
}
function slab(o,d,lo,hi,t0,t1){
  for(let a=0;a<3;a++){
    if(abs(d[a])<1e-12){if(o[a]<lo[a]||o[a]>hi[a]) return false;continue}
    let near=(lo[a]-o[a])/d[a],far=(hi[a]-o[a])/d[a]
    if(near>far) [near,far]=[far,near]
    t0=max(t0,near);t1=min(t1,far)
    if(t0>t1) return false
  }
  return true
}
// With `any`, report the first hit in (t0,t1). Otherwise the hit with the
// largest t, which is nearest the camera.
function cast(index,f,origin,dir,t0,t1,skip,any){
  const {ranges,pos,f:tri}=index,t=f.transforms
  let best=null
  for(const r of ranges){
    if(r.id===skip&&skip>=0) continue
    const b=16*r.group,c=t[b],s=t[b+1]
    const X=origin[0]+f.center[0]-t[b+12],Y=origin[1]+f.center[1]-t[b+13],Z=origin[2]+f.center[2]-t[b+14]
    const o=[c*X+s*Y,c*Y-s*X,Z],d=[c*dir[0]+s*dir[1],c*dir[1]-s*dir[0],dir[2]]
    if(!slab(o,d,r.lo,r.hi,best?max(t0,best.t):t0,t1)) continue
    for(let i=3*r.start;i<3*r.end;i+=3){
      const a=3*tri[i],p=3*tri[i+1],q=3*tri[i+2]
      const e1x=pos[p]-pos[a],e1y=pos[p+1]-pos[a+1],e1z=pos[p+2]-pos[a+2]
      const e2x=pos[q]-pos[a],e2y=pos[q+1]-pos[a+1],e2z=pos[q+2]-pos[a+2]
      const px=d[1]*e2z-d[2]*e2y,py=d[2]*e2x-d[0]*e2z,pz=d[0]*e2y-d[1]*e2x
      const det=e1x*px+e1y*py+e1z*pz
      if(abs(det)<1e-12) continue
      const inv=1/det,sx=o[0]-pos[a],sy=o[1]-pos[a+1],sz=o[2]-pos[a+2]
      const u=(sx*px+sy*py+sz*pz)*inv
      if(u<0||u>1) continue
      const qx=sy*e1z-sz*e1y,qy=sz*e1x-sx*e1z,qz=sx*e1y-sy*e1x
      const w=(d[0]*qx+d[1]*qy+d[2]*qz)*inv
      if(w<0||u+w>1) continue
      const hit=(e2x*qx+e2y*qy+e2z*qz)*inv
      if(hit<=t0||hit>=t1||best&&hit<=best.t) continue
      best={t:hit,id:r.id,local:[o[0]+hit*d[0],o[1]+hit*d[1],o[2]+hit*d[2]]}
      if(any) return best
    }
  }
  return best
}
export function modelParts(params={}){
  if(params.design&&resolveDesign) params={...params,mesh:resolveDesign(params.design)}
  return params.mesh?.parts?partIndex(params.mesh).names.map(p=>p.name):[]
}
// Pixel position of a part's anchor in a width×height frame, the model
// centre, and the share of sample points nobody hides. Without `point` the
// anchor is the part's bounding-box centre, which only other parts can hide.
// A picked surface `point`, in the mesh's own coordinates, can also be
// hidden by its own part, so it is sampled on a small disc facing the camera.
export function locatePart(w,h,seconds,params,name,point){
  const scene=partScene(w,h,seconds,params)
  const id=scene?.index.byName.get(name)
  if(id===undefined) return null
  const {f,index}=scene,part=index.names[id],camera=scale(f.eye,1/PERSPECTIVE)
  const surface=Array.isArray(point)&&point.length===3&&point.every(Number.isFinite)
  const anchor=toWorld(f,part.group,surface?point.map((x,a)=>(x-index.center[a])*index.size):part.center)
  const samples=surface?[[0,0],[1,0],[-1,0],[0,1],[0,-1]].map(([a,b])=>plus(anchor,plus(scale(f.right,a*1.5),scale(f.up,b*1.5)))):
    part.samples.map(l=>toWorld(f,part.group,l))
  let seen=0,centerSeen=false
  const projected=[]
  for(const [i,p] of samples.entries()){
    const ray=minus(camera,p),lift=surface?2/Math.hypot(...ray):2e-4
    const open=!cast(index,f,p,ray,lift,1,surface?-1:id,true)
    const [sx,sy]=toScreen(f,p)
    projected.push({sx,sy,open})
    if(open){seen++;if(i===0)centerSeen=true}
  }
  const [x,y]=toScreen(f,anchor),[cx,cy]=toScreen(f,[0,0,0])
  // When the centre is covered, keep a leader target on the nearest sample
  // that still faces the camera so the callout can stay on screen.
  let vx=x,vy=y
  if(!centerSeen){
    let best=null
    for(const s of projected){
      if(!s.open) continue
      const d=(s.sx-x)**2+(s.sy-y)**2
      if(!best||d<best.d) best={d,sx:s.sx,sy:s.sy}
    }
    if(best){vx=best.sx;vy=best.sy}
  }
  return {x,y,cx,cy,vx,vy,visible:seen/samples.length,hidden:!centerSeen}
}
export function pickPart(w,h,seconds,params,x,y){
  const scene=partScene(w,h,seconds,params)
  if(!scene) return null
  const {f,index}=scene
  const o=plus(scale(f.right,(x-w*.5)/f.k),scale(f.up,(h*.472-y)/f.k))
  const hit=cast(index,f,o,minus(f.eye,scale(o,PERSPECTIVE)),-1e9,.999/PERSPECTIVE,-1,false)
  if(!hit||hit.id<0) return null
  return {name:index.names[hit.id].name,point:hit.local.map((x,a)=>x/index.size+index.center[a])}
}

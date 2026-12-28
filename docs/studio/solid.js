// Millimetres, degrees, indexed triangles. Blood computes the vertex grid,
// the browser validates sketches, assigns face materials and joins the seams.
const rad=Math.PI/180
const cache=new WeakMap()
let core,opening
export async function openSolids(bytes){
  if(core)return
  if(!opening)opening=(async()=>{
    if(!bytes){
      const r=await fetch(new URL('./blood-form.wasm',import.meta.url))
      if(!r.ok)throw Error('Could not load the Blood modelling module.')
      bytes=await r.arrayBuffer()
    }
    const result=await WebAssembly.instantiate(bytes,{})
    const e=result.instance.exports
    e.__wasm_call_ctors?.()
    const ptr=e.blood_alloc(1200000+4096,16)>>>0
    if(!ptr)throw Error('Cannot allocate the model buffer.')
    core={e,ptr}
  })().catch(e=>{opening=null;throw e})
  await opening
}
export const types={box:'Block',tube:'Tube',cylinder:'Cylinder',gear:'Spur gear',spring:'Spring',lathe:'Revolve',prism:'Extrude'}
export function part(kind,options={}){
  return {kind,name:types[kind],x:0,y:0,z:0,rx:0,ry:0,rz:0,depth:16,r:32,bore:kind==='cylinder'?0:12,
    width:36,height:28,teeth:24,tooth:5,turns:6,wire:2.5,bevel:1,copies:1,pitch:0,
    color:'#aebdcd',metal:.81,visible:true,spread:0,spin:0,
    ...(kind==='spring'?{depth:84,r:20}:{}),
    ...(kind==='prism'?{points:[[-24,-18],[22,-18],[30,2],[14,20],[-24,20]]}:{}),
    ...(kind==='lathe'?{points:[[6,-34],[15,-34],[15,-20],[21,-18],[21,-8],[29,-6],[29,1],[19,1],[19,28],[17,30],[6,30]]}:{}),
    ...options}
}
export function preset(name='drive'){
  if(name==='blank')return {name:'New design',parts:[part('box')]}
  if(name==='coil')return {name:'Spring guide',parts:[
    part('cylinder',{name:'Guide',depth:136,r:9,color:'#75899c'}),
    part('spring',{name:'Compression spring',turns:8,wire:3,depth:100,color:'#ed512f'}),
    ...[-1,1].map((q,i)=>part('tube',{name:'Seat '+(i+1),depth:9,r:28,bore:9,z:q*58,bevel:2}))]}
  return {name:'Drive gear',parts:[
    part('gear',{name:'Toothed rim',spread:-28,r:53,teeth:28,tooth:5,depth:18,bore:43,color:'#90a4b9'}),
    part('tube',{name:'Web',spread:-11,r:43,bore:18,depth:8,bevel:0,color:'#dd4629',metal:.4}),
    part('tube',{name:'Hub',spread:6,r:20,bore:9,depth:31,color:'#e9ebf0',bevel:2}),
    part('tube',{name:'Bearing',spread:32,r:12,bore:7,depth:35,color:'#bd823c'}),
    part('cylinder',{name:'Fasteners',spread:24,r:4,depth:4,bevel:.7,copies:8,pitch:32,z:6,color:'#e4e9ef'}),
    part('cylinder',{name:'Hex sockets',spread:24,r:2,depth:1,bevel:0,copies:8,pitch:32,z:8,color:'#212635',sides:6})
  ]}
}
function validate(points,lathe){
  if(!Array.isArray(points)||points.length<3||points.length>96||
    points.some(a=>!Array.isArray(a)||a.length!==2||a.some(n=>!Number.isFinite(n)||Math.abs(n)>2000)||lathe&&a[0]<0))throw Error('Use 3–96 coordinate pairs. Revolve radii must be positive or zero.')
  const n=points.length,turn=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
  let area=0
  const verts=new Set()
  for(let i=0;i<n;i++){
    const a=points[i],b=points[(i+1)%n]
    if(verts.has(String(a)))throw Error('Duplicate sketch point. The last point connects to the first automatically.')
    verts.add(String(a))
    area+=a[0]*b[1]-b[0]*a[1]
    for(let j=i+2;j<n;j++){
      if(!i&&j===n-1)continue
      const c=points[j],d=points[(j+1)%n]
      const overlap=[0,1].every(k=>Math.max(a[k],b[k])>=Math.min(c[k],d[k])&&Math.max(c[k],d[k])>=Math.min(a[k],b[k]))
      if(overlap&&turn(a,b,c)*turn(a,b,d)<=0&&turn(c,d,a)*turn(c,d,b)<=0)throw Error('Sketch edges cross. Move a point before continuing.')
    }
  }
  if(Math.abs(area)<.001)throw Error('The sketch must enclose an area.')
  const ccw=area<0?[...points].reverse():points
  if(!lathe&&ccw.some((a,i)=>turn(a,ccw[(i+1)%n],ccw[(i+2)%n])<0))throw Error('Extrusion needs a convex outline.')
  return ccw
}
function describe(p){
  const {r,depth,copies}=p
  const h=depth/2
  let cols=64,rows,mode=0,lines=[]
  const params=[depth,p.turns,r,p.wire,p.tooth,p.pitch,p.rx*rad,p.ry*rad,p.rz*rad,p.x,p.y,p.z]
  if(p.kind==='spring'){
    if(p.wire>=p.r||p.depth<p.turns*p.wire*2)throw Error('Increase spring length or decrease turns or wire radius.')
    mode=1;cols=12;rows=p.turns*32+3
  }else if(p.kind==='box'||p.kind==='prism'){
    const x=p.width/2,y=p.height/2
    const pts=validate(p.kind==='box'?[[-x,-y],[x,-y],[x,y],[-x,y]]:p.points,false)
    cols=pts.length;rows=4;mode=2;lines=pts.flat()
    for(let k=0;k<2;k++)params[2+k]=pts.reduce((sum,a)=>sum+a[k],0)/cols
  }else if(p.kind==='lathe'){
    const pts=validate(p.points,true)
    lines=pts.flatMap(v=>[...v,0]);rows=pts.length
  }else{
    const teeth=p.kind==='gear',inner=p.kind==='cylinder'?0:p.bore
    if(inner<0||inner>=r)throw Error('Bore radius must be less than the outside radius.')
    cols=teeth?p.teeth*4:p.sides||64
    const b=Math.min(p.bevel,h*.98,(r-inner)*.48),k=+teeth
    const rings=b?[[inner,-h,0],[r-b,-h,k],[r,-h+b,k],[r,h-b,k],[r-b,h,k],[inner,h,0]]:
      [[inner,-h,0],[r,-h,k],[r,h,k],[inner,h,0]]
    rows=rings.length;lines=rings.flat()
  }
  if(!Object.hasOwn(types,p.kind)||params.some(n=>!Number.isFinite(n))||![cols,rows,copies].every(Number.isInteger)||copies<1||copies>48||cols*rows*copies>100000)throw Error('Reduce the part count or sketch detail.')
  return {cols,rows,mode,lines,params,copies}
}
export function meshFor(design){
  if(!core)throw Error('The model engine is not ready.')
  if(cache.has(design))return cache.get(design)
  const {e,ptr}=core
  const vertices=[],indices=[],materials=[],ranges=[],motions=[],groups=[]
  for(const [item,p] of design.parts.entries()){
    if(!p.visible)continue
    const {cols,rows,mode,lines,params,copies}=describe(p)
    const count=cols*rows*copies
    const input=new Float32Array(e.memory.buffer,ptr,1024)
    input.set(params);input.set(lines,16)
    const n=e.form_build(ptr,params.length,ptr+64,lines.length,ptr+4096,300000,mode,cols,rows,copies)
    if(n!==count)throw Error('Blood rejected the model dimensions.')
    const grid=new Float32Array(e.memory.buffer,ptr+4096,count*3)
    const color=parseInt(p.color.slice(1),16),mat=[(color>>16)/255,((color>>8)&255)/255,(color&255)/255,p.metal]
    const base=indices.length,offset=vertices.length/3
    const ids=[]
    for(let i=0;i<count;i++){
      const k=i*3,j=k-3*(i%cols)
      // Collapse shared cap centres to avoid zero-area triangles.
      if(i%cols&&grid[k]===grid[j]&&grid[k+1]===grid[j+1]&&grid[k+2]===grid[j+2])ids.push(ids[j/3])
      else {ids.push(vertices.length/3);vertices.push(grid[k],grid[k+1],grid[k+2])}
    }
    // Parts with equal motion share a matrix. The other parts use body 0.
    let group=0
    if(p.spread||p.spin){
      const spin=p.spin||0,spread=p.spread||0
      const px=spin&&copies===1?p.x+p.pitch:0,py=spin&&copies===1?p.y:0
      const same=motions.findIndex(m=>m.px===px&&m.py===py&&m.spin===spin&&m.spread===spread)
      group=same>=0?same+1:motions.push({px,py,spread,spin})
      if(group>7)throw Error('Use at most seven different part motions. Matching movements share one slot.')
    }
    function tri(a,b,c){
      if(a===b||b===c||a===c)return
      indices.push(a,b,c);materials.push(mat);groups.push(group)
    }
    for(let l=0;l<copies;l++)for(let j=0;j<(mode===0?rows:rows-1);j++)for(let i=0;i<cols;i++){
      const next=(i+1)%cols,start=(l*rows+j)*cols,after=(l*rows+(j+1)%rows)*cols
      const a=ids[start+i],b=ids[start+next],c=ids[after+next],d=ids[after+i]
      tri(a,b,c);tri(a,c,d)
    }
    ranges.push({item,base,end:indices.length,offset})
    if(vertices.length>300000||indices.length>300000)throw Error('This scene exceeds 100,000 vertices or faces. Reduce repetitions or detail.')
  }
  if(!indices.length)throw Error('Show at least one part.')
  const lo=[Infinity,Infinity,Infinity],hi=lo.map(v=>-v)
  vertices.forEach((v,i)=>{const k=i%3;lo[k]=Math.min(lo[k],v);hi[k]=Math.max(hi[k],v)})
  const scale=116/(Math.hypot(...hi.map((v,k)=>v-lo[k]))||1)
  for(const m of motions){
    m.x=(m.px-(hi[0]+lo[0])*.5)*scale
    m.y=(m.py-(hi[1]+lo[1])*.5)*scale
    m.dz=m.spread*scale
  }
  const parts=ranges.filter(r=>r.end>r.base).map(r=>({name:design.parts[r.item].name,start:r.base,end:r.end}))
  const result={vertices,indices,materials,ranges,groups,motions,parts}
  cache.set(design,result)
  return result
}
export function objText(design){
  const {vertices,indices,ranges}=meshFor(design)
  const lines=['# Take One • model coordinates in millimetres']
  for(let i=0;i<vertices.length;i+=3)lines.push('v '+vertices.slice(i,i+3).map(v=>+v.toFixed(6)).join(' '))
  for(const r of ranges){
    lines.push('o '+design.parts[r.item].name.replace(/[^\w.-]/g,'_'))
    for(let i=r.base;i<r.end;i+=3)lines.push('f '+(indices[i]+1)+' '+(indices[i+1]+1)+' '+(indices[i+2]+1))
  }
  return lines.join('\n')+'\n'
}

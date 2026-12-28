// STEP/STP tessellation with OpenCascade (occt-import-js, LGPL-2.1). The
// pinned engine is verified before it runs. File bytes never leave the device.
const dist='https://cdn.jsdelivr.net/npm/occt-import-js@0.0.23/dist/'
const engine=[
  {name:'occt-import-js.js',bytes:96871,hash:'3fb44ce11d00611f9b3f3c5775d520ebab48930c1f08279b7b1316f05f0d3379'},
  {name:'occt-import-js.wasm',bytes:7604031,hash:'33391fc9d94ea5c869a6718488bf0a9a464222bac9bdc764dfe1690cef281952'}
]
const cacheName='take-one-occt-0.0.23'
const MAX_TRIANGLES=600000
const report=(stage,loaded,total)=>postMessage({event:'progress',stage,loaded,total})
// OpenCascade returns linear RGB. Parts keep the display colour written in the file.
const display=rgb=>Array.isArray(rgb)&&rgb.length===3&&rgb.every(Number.isFinite)?
  rgb.map(c=>Math.round(1000*(c<=.0031308?12.92*c:1.055*Math.max(0,c)**(1/2.4)-.055))/1000):null

async function valid(data,asset){
  if(data.byteLength!==asset.bytes)return false
  const digest=await crypto.subtle.digest('SHA-256',data)
  return Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')===asset.hash
}
async function download(asset,cache,done,total){
  const url=dist+asset.name
  try{
    const hit=await cache?.match(url)
    if(hit){
      const data=await hit.arrayBuffer()
      if(await valid(data,asset))return data
    }
  }catch{}
  let response
  try{
    response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer'})
    if(!response.ok||!response.body)throw Error()
  }catch{throw Error('Cannot download the STEP engine. Check your connection and try again.')}
  const data=new Uint8Array(asset.bytes),reader=response.body.getReader()
  let size=0
  while(true){
    const {done:end,value}=await reader.read()
    if(end)break
    if(value.byteLength>data.length-size)throw Error('The STEP engine download has an unexpected size.')
    data.set(value,size);size+=value.byteLength
    report('engine',done+size,total)
  }
  if(!await valid(data.buffer,asset))throw Error('The STEP engine did not pass verification. Check for an updated studio.')
  try{await cache?.put(url,new Response(data.buffer.slice(0)))}catch{}
  return data.buffer
}
async function openEngine(){
  let cache=null
  try{cache=await caches.open(cacheName)}catch{}
  const total=engine.reduce((n,a)=>n+a.bytes,0)
  report('engine',0,total)
  const js=await download(engine[0],cache,0,total)
  const wasm=await download(engine[1],cache,engine[0].bytes,total)
  const url=URL.createObjectURL(new Blob([js],{type:'text/javascript'}))
  try{importScripts(url)}finally{URL.revokeObjectURL(url)}
  return self.occtimportjs({wasmBinary:wasm,locateFile:name=>dist+name})
}

// Same cleaning as OBJ object names, so callout labels read the same way.
const partName=s=>String(s||'').replace(/[\u0000-\u001f\u007f]/g,'').replace(/\s+/g,' ').trim().slice(0,120)||'Part'
// Part ids come from the assembly path and repeat counts among siblings, so
// they stay the same across imports and tessellation settings.
function flatten(result){
  const parts=[],used=new Set()
  const visit=(node,path,ids)=>{
    const seen=new Map()
    const label=n=>(n.name||'').trim()
    for(const [k,m] of node.meshes.entries()){
      const mesh=result.meshes[m]
      if(!mesh)continue
      used.add(m)
      const name=partName(label(node)&&node.meshes.length===1?label(node):(mesh.name||'').trim()||label(node))
      parts.push({mesh,name,path:[...path],key:[...ids,'mesh'+k].join('/')})
    }
    for(const child of node.children){
      const name=label(child)||'Node'
      const n=(seen.get(name)||0)+1
      seen.set(name,n)
      visit(child,label(child)?[...path,label(child)]:path,[...ids,name.replace(/[/#]/g,'_')+'#'+n])
    }
  }
  visit(result.root,[],[])
  result.meshes.forEach((mesh,m)=>{if(!used.has(m))parts.push({mesh,name:partName(mesh.name),path:[],key:'loose/mesh'+m})})
  return parts
}

function pack(result){
  const parts=flatten(result)
  let vertices=0,triangles=0
  for(const {mesh} of parts){
    vertices+=mesh.attributes.position.array.length/3
    triangles+=mesh.index.array.length/3
  }
  if(!triangles)throw Error('This STEP file has no solid or surface geometry to display.')
  if(triangles>MAX_TRIANGLES)throw Error('This STEP model needs '+triangles.toLocaleString('en')+' triangles. The studio supports up to '+MAX_TRIANGLES.toLocaleString('en')+'.')
  const positions=new Float32Array(vertices*3),normals=new Float32Array(vertices*3)
  const indices=new Uint32Array(triangles*3),colors=new Float32Array(triangles*3).fill(-1)
  const out=[]
  let v=0,t=0
  for(const [index,{mesh,name,path,key}] of parts.entries()){
    const p=mesh.attributes.position.array,n=mesh.attributes.normal?.array,f=mesh.index.array
    const count=p.length/3,base=v,first=t
    const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity]
    // CAD is Z-up. The studio camera is Y-up, so (x, y, z) becomes (x, z, -y).
    for(let i=0;i<p.length;i+=3){
      const q=[p[i],p[i+2],-p[i+1]]
      for(let k=0;k<3;k++){
        if(!Number.isFinite(q[k]))throw Error('This STEP file contains invalid coordinates.')
        positions[v*3+i+k]=q[k]
        if(q[k]<lo[k])lo[k]=q[k]
        if(q[k]>hi[k])hi[k]=q[k]
      }
      if(n&&n.length===p.length){
        normals[v*3+i]=n[i];normals[v*3+i+1]=n[i+2];normals[v*3+i+2]=-n[i+1]
      }
    }
    for(let i=0;i<f.length;i++){
      if(!(f[i]>=0&&f[i]<count))throw Error('This STEP file contains invalid triangles.')
      indices[t*3+i]=f[i]+base
    }
    const color=display(mesh.color)
    const tris=f.length/3
    if(color)for(let i=0;i<tris;i++)colors.set(color,(t+i)*3)
    for(const face of mesh.brep_faces||[]){
      const shade=display(face.color)
      if(shade&&face.first>=0&&face.last<tris)for(let i=face.first;i<=face.last;i++)colors.set(shade,(t+i)*3)
    }
    v+=count;t+=tris
    // start and end index `indices`, like OBJ parts. Callouts read name, start and end.
    out.push({name,start:first*3,end:t*3,id:key,index,path,color,vertices:[base,v],
      min:lo.map(x=>Math.round(x*1000)/1000),max:hi.map(x=>Math.round(x*1000)/1000)})
  }
  return {positions,normals,indices,colors,parts:out,triangles,vertices,smooth:parts.every(({mesh})=>mesh.attributes.normal)}
}

onmessage=async({data:{bytes,params}})=>{
  try{
    const occt=await openEngine()
    report('parse')
    const started=performance.now()
    const result=occt.ReadStepFile(new Uint8Array(bytes),params)
    const parseMs=Math.round(performance.now()-started)
    bytes=null
    if(!result?.success)throw Error('This file could not be read as STEP. Check that it is a valid AP203, AP214 or AP242 export.')
    report('mesh')
    const mesh=pack(result)
    postMessage({event:'done',mesh,parseMs},[mesh.positions.buffer,mesh.normals.buffer,mesh.indices.buffer,mesh.colors.buffer])
  }catch(e){
    const message=e instanceof RangeError||/memory|abort/i.test(e?.message||'')?
      'The browser ran out of memory while reading this STEP file. Close other tabs or simplify the assembly.':e?.message||String(e)
    postMessage({event:'error',error:message})
  }
}

// Read triangle geometry, names, node transforms and base colours from
// glTF 2.0: a .glb, or a .gltf whose buffers are embedded data: URIs.
// Normals, UVs, skins, morph targets, cameras and animations are ignored.
// The result has the same shape as parseOBJ: vertices, indices, parts and
// per-triangle materials. Each mesh node becomes a part named after the
// node, else its mesh, else the nearest named ancestor.
import {partName,surfaceFinish} from './model.js'

const WIDTH={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT2:4,MAT3:9,MAT4:16}
const READ={5120:['getInt8',1],5121:['getUint8',1],5122:['getInt16',2],5123:['getUint16',2],5125:['getUint32',4],5126:['getFloat32',4]}
const UNSUPPORTED=['KHR_draco_mesh_compression','EXT_meshopt_compression','KHR_meshopt_compression','KHR_mesh_quantization']
const LIMIT=100000
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b))
const finite=(v,d)=>Number.isFinite(v)?v:d

export function parseGLTF(data){
  const bytes=new Uint8Array(data)
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  let json,bin
  try{
    if(bytes.length>=12&&view.getUint32(0,true)===0x46546c67){
      if(view.getUint32(4,true)!==2) throw Error('Use a glTF 2.0 GLB.')
      for(let at=12;at+8<=bytes.length;){
        const length=view.getUint32(at,true),type=view.getUint32(at+4,true),start=at+8
        if(start+length>bytes.length) throw Error('This GLB is truncated.')
        if(type===0x4e4f534a&&!json) json=JSON.parse(new TextDecoder().decode(bytes.subarray(start,start+length)))
        else if(type===0x004e4942&&!bin) bin=bytes.subarray(start,start+length)
        at=start+length
      }
    }else json=JSON.parse(new TextDecoder().decode(bytes))
  }catch(error){
    throw error instanceof SyntaxError?Error('This glTF file is not valid JSON.'):error
  }
  if(!json||typeof json!=='object') throw Error('This GLB has no glTF scene description.')
  if(!/^2\./.test(json.asset?.version)) throw Error('Use a glTF 2.0 file.')
  const blocked=(json.extensionsRequired||[]).filter(x=>UNSUPPORTED.includes(x))
  if(blocked.length) throw Error('Compressed glTF ('+blocked.join(', ')+') is not supported. Export without mesh compression.')
  const list=k=>Array.isArray(json[k])?json[k]:[]
  const [accessors,views,nodes,meshes]=['accessors','bufferViews','nodes','meshes'].map(list)
  const buffers=list('buffers').map((b,i)=>{
    if(b?.uri===undefined){
      if(i===0&&bin) return bin
      throw Error('This glTF is missing its binary buffer.')
    }
    const embedded=/^data:[^,]*;base64,/.exec(b.uri)
    if(!embedded) throw Error('Use a .glb, or a .gltf with embedded buffers. Linked .bin files cannot be read.')
    const text=atob(b.uri.slice(embedded[0].length)),out=new Uint8Array(text.length)
    for(let j=0;j<text.length;j++) out[j]=text.charCodeAt(j)
    return out
  })
  // Each accessor element as plain numbers. Missing bufferViews read as zeros.
  function read(index,types){
    const a=accessors[index],width=WIDTH[a?.type],[get,size]=READ[a?.componentType]||[]
    if(!a||!width||!get||!Number.isInteger(a.count)||a.count<0) throw Error('This glTF has an invalid accessor.')
    if(!types.includes(a.type+':'+a.componentType)) throw Error('This glTF stores geometry in an unsupported format.')
    if(a.sparse) throw Error('Sparse glTF accessors are not supported.')
    const out=new (a.componentType===5126?Float32Array:Uint32Array)(a.count*width)
    if(a.bufferView===undefined) return out
    const v=views[a.bufferView],buf=buffers[v?.buffer]
    if(!buf) throw Error('This glTF has an invalid buffer view.')
    const stride=v.byteStride||width*size,first=(v.byteOffset||0)+(a.byteOffset||0)
    const last=a.count?first+stride*(a.count-1)+width*size:first
    if(last>(v.byteOffset||0)+v.byteLength||(v.byteOffset||0)+v.byteLength>buf.length) throw Error('A glTF accessor runs past its buffer.')
    const dv=new DataView(buf.buffer,buf.byteOffset,buf.byteLength)
    for(let i=0;i<a.count;i++)for(let j=0;j<width;j++) out[i*width+j]=dv[get](first+i*stride+j*size,true)
    return out
  }
  const textures=[]
  const colors=list('materials').map(m=>{
    const pbr=m?.pbrMetallicRoughness||{},gloss=m?.extensions?.KHR_materials_pbrSpecularGlossiness
    const factor=Array.isArray(pbr.baseColorFactor)?pbr.baseColorFactor:gloss?.diffuseFactor||[1,1,1,1]
    // Base colour factors are linear. The shaders take display values.
    const color=[0,1,2].map(i=>clamp(finite(+factor[i],1),0,1)**(1/2.2))
    color.push(gloss?surfaceFinish(0,1-finite(gloss.glossinessFactor,1)):
      surfaceFinish(finite(pbr.metallicFactor,1),finite(pbr.roughnessFactor,1)))
    const image=list('images')[list('textures')[(pbr.baseColorTexture||gloss?.diffuseTexture)?.index]?.source]
    if(image) textures.push({color,image})
    return color
  })

  const vertices=[],indices=[],parts=[],materials=[],welded=new Map()
  let colored=false
  function primitive(p,matrix,name){
    const mode=p?.mode??4
    if(![4,5,6].includes(mode)||p.attributes?.POSITION===undefined) return
    const pos=read(p.attributes.POSITION,['VEC3:5126']),count=pos.length/3
    const local=new Uint32Array(count)
    for(let i=0;i<count;i++){
      const x=pos[3*i],y=pos[3*i+1],z=pos[3*i+2],m=matrix
      const w=[m[0]*x+m[4]*y+m[8]*z+m[12],m[1]*x+m[5]*y+m[9]*z+m[13],m[2]*x+m[6]*y+m[10]*z+m[14]]
      if(w.some(t=>!Number.isFinite(t)||Math.abs(t)>1e12)) throw Error('This glTF has invalid coordinates.')
      // Normals are recomputed per face, so vertices split only for normals
      // or UVs merge back. This keeps CAD exports under the vertex limit.
      const key=w.map(Math.fround).join(',')
      let k=welded.get(key)
      if(k===undefined){
        k=vertices.length/3
        if(k>=LIMIT) throw Error('Use a model with at most 100,000 vertices.')
        welded.set(key,k);vertices.push(...w)
      }
      local[i]=k
    }
    let order=p.indices===undefined?null:read(p.indices,['SCALAR:5121','SCALAR:5123','SCALAR:5125'])
    const n=order?order.length:count,at=i=>order?order[i]:i
    const triangles=[]
    if(mode===4) for(let i=0;i+2<n;i+=3) triangles.push(at(i),at(i+1),at(i+2))
    else for(let i=2;i<n;i++){
      if(mode===6) triangles.push(at(0),at(i-1),at(i))
      else triangles.push(...(i%2?[at(i-1),at(i-2),at(i)]:[at(i-2),at(i-1),at(i)]))
    }
    const start=indices.length,material=colors[p.material]||null
    for(let i=0;i<triangles.length;i+=3){
      const t=[triangles[i],triangles[i+1],triangles[i+2]]
      if(t.some(j=>j>=count)) throw Error('This glTF has a face with a missing vertex.')
      const [a,b,c]=t.map(j=>local[j])
      if(a===b||b===c||a===c) continue
      indices.push(a,b,c);materials.push(material)
    }
    if(indices.length>3*LIMIT) throw Error('Use a model with at most 100,000 triangles.')
    colored||=!!material&&indices.length>start
    const last=parts.at(-1)
    if(indices.length===start||!name) return
    if(last?.name===name&&last.end===start) last.end=indices.length
    else if(parts.length<4096) parts.push({name,start,end:indices.length})
  }

  const scene=list('scenes')[json.scene??0]
  const children=new Set(nodes.flatMap(n=>Array.isArray(n?.children)?n.children:[]))
  const roots=Array.isArray(scene?.nodes)?scene.nodes:nodes.map((_,i)=>i).filter(i=>!children.has(i))
  const stack=roots.map(i=>[i,IDENTITY,'',0]),seen=new Set()
  while(stack.length){
    const [i,parent,inherited,depth]=stack.pop(),node=nodes[i]
    if(!node||seen.has(i)||depth>64) continue
    seen.add(i)
    const matrix=multiply(parent,transform(node)),own=partName(String(node.name??''))
    const mesh=meshes[node.mesh]
    if(mesh) for(const p of Array.isArray(mesh.primitives)?mesh.primitives:[])
      primitive(p,matrix,own||partName(String(mesh.name??''))||inherited)
    if(Array.isArray(node.children)) for(const c of [...node.children].reverse()) stack.push([c,matrix,own||inherited,depth+1])
  }
  if(!indices.length) throw Error('This glTF has no triangle meshes in its scene.')
  const result={vertices,indices}
  if(parts.length) result.parts=parts
  if(colored) result.materials=materials
  return {mesh:result,textures,buffers,views}
}

const IDENTITY=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]
function transform(node){
  if(Array.isArray(node.matrix)&&node.matrix.length===16&&node.matrix.every(Number.isFinite)) return node.matrix
  const vec=(v,d)=>Array.isArray(v)&&v.length===d.length&&v.every(Number.isFinite)?v:d
  let [x,y,z,w]=vec(node.rotation,[0,0,0,1])
  const [sx,sy,sz]=vec(node.scale,[1,1,1]),[tx,ty,tz]=vec(node.translation,[0,0,0])
  const n=Math.hypot(x,y,z,w)||1
  x/=n;y/=n;z/=n;w/=n
  return [(1-2*(y*y+z*z))*sx,2*(x*y+z*w)*sx,2*(x*z-y*w)*sx,0,
    2*(x*y-z*w)*sy,(1-2*(x*x+z*z))*sy,2*(y*z+x*w)*sy,0,
    2*(x*z+y*w)*sz,2*(y*z-x*w)*sz,(1-2*(x*x+y*y))*sz,0,
    tx,ty,tz,1]
}
// Column-major a·b.
function multiply(a,b){
  const out=new Array(16)
  for(let c=0;c<4;c++)for(let r=0;r<4;r++){
    let s=0
    for(let k=0;k<4;k++) s+=a[4*k+r]*b[4*c+k]
    out[4*c+r]=s
  }
  return out
}

// Embedded base colour textures tint their material by the image's average
// colour. There are no UVs on the mesh, so the image itself is not mapped.
export async function loadGLTF(data){
  const {mesh,textures,buffers,views}=parseGLTF(data)
  for(const {color,image} of textures.slice(0,32)){
    try{
      let blob
      if(image.bufferView!==undefined){
        const v=views[image.bufferView],buf=buffers[v?.buffer]
        if(!buf) continue
        blob=new Blob([buf.subarray(v.byteOffset||0,(v.byteOffset||0)+v.byteLength)],{type:image.mimeType||''})
      }else if(/^data:image\//.test(image.uri)) blob=await (await fetch(image.uri)).blob()
      else continue
      const bitmap=await createImageBitmap(blob,{resizeWidth:16,resizeHeight:16,resizeQuality:'medium'})
      const canvas=new OffscreenCanvas(16,16),g=canvas.getContext('2d',{willReadFrequently:true})
      g.drawImage(bitmap,0,0);bitmap.close()
      const px=g.getImageData(0,0,16,16).data,sum=[0,0,0]
      for(let i=0;i<px.length;i+=4)for(let j=0;j<3;j++) sum[j]+=px[i+j]
      for(let j=0;j<3;j++) color[j]*=sum[j]/(255*256)
    }catch{}
  }
  return mesh
}

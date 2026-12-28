import {fingerprint} from './interview-store.js'

// OpenCascade output is cached by file content and tessellation settings.
// The session map covers re-imports. IndexedDB covers project reopen.
const params={linearUnit:'millimeter',linearDeflectionType:'bounding_box_ratio',linearDeflection:.003,angularDeflection:.6}
const version='occt-0.0.23/y-up/parts/'+Object.values(params).join(',')
const session=new Map()
const KEEP=4

export const stepFile=name=>/\.(step|stp)$/i.test(name||'')

function database(){
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open('take-one-cad',1)
    open.onupgradeneeded=()=>{
      open.result.createObjectStore('meshes')
      open.result.createObjectStore('saved')
    }
    open.onsuccess=()=>resolve(open.result)
    open.onerror=()=>reject(open.error)
  })
}
async function stored(key,value){
  let db
  try{
    db=await database()
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction(['meshes','saved'],value?'readwrite':'readonly')
      const store=tx.objectStore('meshes'),saved=tx.objectStore('saved')
      if(!value){
        const get=store.get(key)
        get.onsuccess=()=>resolve(get.result)
      }else{
        store.put(value,key);saved.put(Date.now(),key)
        const keys=saved.getAllKeys(),times=saved.getAll()
        tx.oncomplete=()=>resolve()
        times.onsuccess=()=>{
          const rows=keys.result.map((k,i)=>[k,times.result[i]]).sort((a,b)=>b[1]-a[1])
          for(const [old] of rows.slice(KEEP)){store.delete(old);saved.delete(old)}
        }
      }
      tx.onerror=()=>reject(tx.error)
    })
  }catch{return null}
  finally{db?.close()}
}

function run(bytes,progress){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./step-worker.js',import.meta.url),{name:'Take One · STEP'})
    let started,timer
    const finish=(error,value)=>{
      clearInterval(timer);worker.terminate()
      error?reject(error):resolve(value)
    }
    worker.onmessage=({data})=>{
      if(data.event==='progress'){
        if(data.stage==='engine')progress('Loading the STEP engine…',data.loaded/data.total)
        else if(data.stage==='parse'){
          started=performance.now()
          const tick=()=>progress('Reading CAD geometry… '+Math.round((performance.now()-started)/1000)+' s. Large assemblies can take a minute or more.')
          tick();timer=setInterval(tick,1000)
        }else{clearInterval(timer);progress('Building the 3D mesh…')}
      }else if(data.event==='done')finish(null,data)
      else finish(Error(data.error||'This STEP file could not be read.'))
    }
    worker.onerror=e=>{e.preventDefault?.();finish(Error('The STEP engine stopped unexpectedly. The file may be too large for this browser.'))}
    worker.postMessage({bytes,params},[bytes])
  })
}

function model(data,name){
  const {positions,normals,indices,colors,parts,smooth}=data
  return {format:'step',name,units:'mm',up:'Z',axes:'x,z,-y',vertices:positions,normals:smooth?normals:null,indices,colors,parts}
}

export async function parseSTEP(blob,{name=blob.name,progress=()=>{}}={}){
  if(blob.size>256*1024**2)throw Error('Use a STEP file up to 256 MB.')
  const head=new TextDecoder().decode(await blob.slice(0,2048).arrayBuffer()).replace(/^\uFEFF/,'').trimStart()
  if(!head.startsWith('ISO-10303-21'))throw Error('This is not a STEP file. Export the CAD model as STEP (AP203, AP214 or AP242).')
  const key=version+'/'+await fingerprint(blob)
  if(session.has(key))return session.get(key)
  const job=(async()=>{
    progress('Checking for a cached mesh…')
    const cached=await stored(key)
    if(cached)return cached
    const started=performance.now()
    const {mesh,parseMs}=await run(await blob.arrayBuffer(),progress)
    mesh.timing={parseMs,totalMs:Math.round(performance.now()-started)}
    console.info(`STEP ${name}: ${mesh.parts.length} parts, ${mesh.triangles} triangles, parsed in ${(parseMs/1000).toFixed(1)} s`)
    await stored(key,mesh)
    return mesh
  })().then(data=>model(data,name))
  session.set(key,job)
  try{return await job}
  catch(e){session.delete(key);throw e}
}

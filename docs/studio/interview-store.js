// Keep transcripts and timelines independent of the single Studio autosave.
// Blob digests are SHA-256 of ordered, fixed-size SHA-256 leaves (including
// the last, possibly short, leaf). WebCrypto never sees the whole movie.
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
const sha=data=>crypto.subtle.digest('SHA-256',data)
export async function fingerprint(blob,{signal,progress=()=>{}}={}){
  const size=4*1024**2,leaves=new Uint8Array(Math.ceil(blob.size/size)*32)
  for(let i=0;i<blob.size;i+=size){
    signal?.throwIfAborted()
    leaves.set(new Uint8Array(await sha(await blob.slice(i,i+size).arrayBuffer())),32*i/size)
    progress('Verifying local file…',Math.min(1,(i+size)/blob.size))
  }
  signal?.throwIfAborted()
  return 'tree4m-'+hex(await sha(leaves))
}
export const hashText=async s=>hex(await sha(new TextEncoder().encode(s)))

function open(){
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('take-one-interviews',2)
    req.onupgradeneeded=()=>{
      for(const name of ['sources','transcripts','drafts','outputs','versions','decisions'])
        if(!req.result.objectStoreNames.contains(name))req.result.createObjectStore(name)
    }
    req.onsuccess=()=>{
      req.result.onversionchange=()=>req.result.close()
      resolve(req.result)
    }
    req.onerror=()=>reject(req.error)
  })
}
async function transaction(name,write,op){
  const db=await open()
  try{
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction(name,write?'readwrite':'readonly')
      tx.onabort=()=>reject(tx.error||Error('Could not save interview data. Check browser storage.'))
      const request=op(Array.isArray(name)?tx:tx.objectStore(name))
      tx.oncomplete=()=>resolve(request?.result)
    })
  }finally{db.close()}
}
export const get=(name,key)=>transaction(name,false,s=>s.get(key))
export const put=(name,key,value)=>transaction(name,true,s=>s.put(value,key))
export const remove=(name,key)=>transaction(name,true,s=>s.delete(key))
export const list=(name,prefix='')=>transaction(name,false,s=>s.getAll(IDBKeyRange.bound(prefix,prefix+'\uffff')))

export function draftSnapshot(project){
  const {previous,studio,...draft}=project
  return structuredClone(draft)
}

// Keep one small list of current heads. Only fetch older timelines when
// requested. A restored edit becomes the next version, never a rewind
// that discards later work or re-approves an old batch selection.
const draftStores=['drafts','versions','outputs']
let saving=Promise.resolve()
export function saveDraft(project){
  const draft=draftSnapshot(project),{digest,id}=draft.interview
  const key=digest+'/'+id
  const write=saving.then(async()=>{
    const revision=await hashText(JSON.stringify(draft))
    let row
    await transaction(draftStores,true,tx=>{
      const heads=tx.objectStore('drafts'),request=heads.get(key)
      request.onsuccess=()=>{
        const old=request.result
        if(old?.revision===revision){row=old;return}
        const version=old?(old.version||1)+1:1
        if(old)tx.objectStore('versions').add({...old,version:version-1},key+'/'+(version-1))
        row={key,revision,draft,version,updated:Date.now()}
        heads.put(row,key)
        tx.objectStore('outputs').delete('review/'+key)
      }
    })
    return row
  })
  saving=write.catch(()=>{})
  return write
}
export async function removeDraft(key){
  await saving
  await transaction(draftStores,true,tx=>{
    tx.objectStore('drafts').delete(key)
    tx.objectStore('versions').delete(IDBKeyRange.bound(key+'/',key+'/\uffff'))
    tx.objectStore('outputs').delete('review/'+key)
  })
}
export function bindSource(project,asset){
  const draft=draftSnapshot(project)
  const {digest,length}=draft.interview
  if(!digest||digest!==asset?.interviewDigest||length!=null&&length!==asset.len)
    throw Error('Relink the original interview before editing.')
  const src=draft.shortSource.src
  for(const track of draft.tracks)for(const c of track.clips)if(c.src===src){
    if(!Number.isSafeInteger(c.off)||!Number.isSafeInteger(c.len)||c.off<0||c.len<1||c.off+c.len>asset.len)
      throw Error('A saved range falls outside the original recording.')
    c.src=asset.id
  }
  draft.shortSource.src=asset.id
  return draft
}

// Keep batch and paired exports on the same aspect switch as the editor.
export {changeView} from './edit.js'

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
    const req=indexedDB.open('take-one-interviews',1)
    req.onupgradeneeded=()=>{
      for(const name of ['sources','transcripts','drafts','outputs'])req.result.createObjectStore(name)
    }
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(req.error)
  })
}
async function transaction(name,write,op){
  const db=await open()
  try{
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction(name,write?'readwrite':'readonly')
      tx.onabort=()=>reject(tx.error||Error('Could not save interview data. Check browser storage.'))
      const request=op(tx.objectStore(name))
      tx.oncomplete=()=>resolve(request?.result)
    })
  }finally{db.close()}
}
export const get=(name,key)=>transaction(name,false,s=>s.get(key))
export const put=(name,key,value)=>transaction(name,true,s=>s.put(value,key))
export const remove=(name,key)=>transaction(name,true,s=>s.delete(key))
export const list=(name,prefix='')=>transaction(name,false,s=>s.getAll(IDBKeyRange.bound(prefix,prefix+'\uffff')))

export function draftSnapshot(project){
  const {previous,...draft}=project
  return structuredClone(draft)
}
export async function saveDraft(project){
  const draft=draftSnapshot(project),{digest,id}=draft.interview
  const key=digest+'/'+id
  const revision=await hashText(JSON.stringify(draft))
  await put('drafts',key,{key,revision,draft})
  return {key,revision,draft}
}
export function bindSource(project,asset){
  const draft=draftSnapshot(project)
  if(draft.interview.digest!==asset.interviewDigest)throw Error('Relink the original interview before editing.')
  const src=draft.shortSource.src
  for(const track of draft.tracks)for(const c of track.clips)if(c.src===src)c.src=asset.id
  draft.shortSource.src=asset.id
  return draft
}

// A horizontal and vertical version share cuts, words and tracks, while
// static crop, pan and caption positions can be adjusted independently.
export function changeView(project,tall){
  if(project.tall===tall)return
  if(project.interview){
    const views=project.interview.framing??={}
    const current=views[project.tall?'tall':'wide']={}
    const target=views[tall?'tall':'wide']
    for(const track of project.tracks)for(const clip of track.clips){
      if(!['text','video','image'].includes(clip.kind))continue
      const {x,y,scale}=clip
      current[clip.id]={x,y,scale}
      const next=target?.[clip.id]
      if(next&&[next.x,next.y,next.scale].every(Number.isFinite)){
        clip.x=next.x;clip.y=next.y;clip.scale=next.scale
      }
    }
  }
  project.tall=tall
}

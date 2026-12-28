// Timeline snapshots reference immutable, content-addressed media. The local
// store also accepts the original {p, files} autosave until its first new save.
import {all,duration,uid} from './edit.js'
import {fingerprint,hashText} from './interview-store.js'

const recentLimit=20,heads=new Map(),digests=new WeakMap()
const key=id=>'project/'+id
const history=(id,rev)=>'version/'+id+'/'+rev
const request=r=>new Promise((resolve,reject)=>{
  r.onsuccess=()=>resolve(r.result)
  r.onerror=()=>reject(r.error)
})
async function transact(mode,fn){
  const open=indexedDB.open('takeone-v1',1)
  open.onupgradeneeded=()=>open.result.createObjectStore('local')
  const db=await request(open)
  try{
    const tx=db.transaction('local',mode),store=tx.objectStore('local')
    const done=new Promise((resolve,reject)=>{
      tx.onabort=()=>reject(tx.error||Error('Local storage could not save this edit.'))
      tx.oncomplete=resolve
    })
    try{
      const value=await fn(store)
      await done
      return value
    }catch(error){
      try{tx.abort()}catch{}
      await done.catch(()=>{})
      throw error
    }
  }finally{db.close()}
}
export function identify(p){
  p.studio??={id:uid()}
  return p.studio.id
}
export function copyProject(original){
  const copy=structuredClone(original)
  delete copy.previous
  copy.studio={id:uid()}
  copy.name=original.name.slice(0,58)+' · copy'
  if(copy.interview)copy.interview.id=uid()
  return copy
}
export function catalog(){
  return transact('readonly',async store=>{
    const rows=await request(store.getAll(IDBKeyRange.bound('project/','project/\uffff')))
    return rows.sort((a,b)=>b.at-a.at)
  })
}
function rememberBlob(blob,digest){
  digests.set(blob,Promise.resolve(digest))
}
async function linkFiles(files,p){
  const links=[],blobs=new Map()
  const used=new Set()
  for(let edit=p;edit;edit=edit.previous)for(const c of all(edit))if(c.src)used.add(c.src)
  for(const {blob,...meta} of files){
    if(!blob&&meta.linked){links.push(meta);continue}
    // Ignore large temporary bin items during a file picker or indexing
    // operation. A referenced original always gets a durable link.
    if(blob.size>536870912&&!used.has(meta.id)&&!meta.interviewDigest)continue
    if(!digests.has(blob))digests.set(blob,meta.interviewDigest?Promise.resolve(meta.interviewDigest):fingerprint(blob))
    const digest=await digests.get(blob)
    if(meta.interviewDigest&&meta.interviewDigest!==digest)throw Error('Source changed. Relink the original recording.')
    const linked=blob.size>536870912
    if(!linked)blobs.set(digest,blob)
    links.push({...meta,digest,linked})
  }
  return {links,blobs}
}
export async function writeProject(p,files,{label='',frame=0,selected}={}){
  const id=identify(p)
  const {links,blobs}=await linkFiles(files,p)
  const signature=await hashText(JSON.stringify([p,links]))
  const row=await transact('readwrite',async store=>{
    const current=await request(store.get(key(id)))
    // A delayed autosave from a second tab must not roll a newer edit back.
    if(current?.head!==heads.get(id))throw Error('Edited in another tab. Save a copy to keep both edits.')
    const unchanged=current?.signature===signature&&!label
    const rev=unchanged?current.head:uid(),at=Date.now()
    const versions=current?.versions||[]
    if(!unchanged){
      for(const [digest,blob] of blobs){
        const address='media/'+digest
        if(!await request(store.getKey(address)))store.add(blob,address)
      }
      store.add({p,links,frame,selected},history(id,rev))
      versions.unshift({rev,label,at,name:p.name,frames:duration(p),tall:p.tall,n:(current?.n||0)+1})
      let auto=0
      for(const old of [...versions])if(!old.label&&++auto>recentLimit){
        versions.splice(versions.indexOf(old),1)
        store.delete(history(id,old.rev))
      }
    }
    const row={id,head:rev,n:versions[0].n,name:p.name,frames:duration(p),tall:p.tall,versions,at,signature,
      frame,selected,count:links.length,linked:links.some(a=>a.linked)}
    store.put(row,key(id))
    store.put({format:'take-one-projects-v1',id},'edit')
    return row
  })
  heads.set(id,row.head)
  return row
}
export async function readProject(id,rev){
  return transact('readonly',async store=>{
    if(!id){
      const active=await request(store.get('edit'))
      if(active?.format!=='take-one-projects-v1')return active
      id=active.id
    }
    const row=await request(store.get(key(id)))
    if(!row)throw Error('Project unavailable in this browser.')
    const version=await request(store.get(history(id,rev||row.head)))
    if(!version)throw Error('Version no longer available.')
    const files=[]
    for(const link of version.links){
      const blob=link.linked?null:await request(store.get('media/'+link.digest))
      if(!blob&&!link.linked)throw Error('Missing local media for '+link.name+'.')
      if(blob)rememberBlob(blob,link.digest)
      files.push({...link,blob})
    }
    return {...version,...(!rev?{frame:row.frame,selected:row.selected}:{}),files,row}
  })
}
// Only adopt a project after all its retained assets decoded successfully.
export function opened(row){
  if(row)heads.set(row.id,row.head)
}

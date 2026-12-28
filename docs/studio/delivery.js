// Browser/WASM boundary only. Blood owns coverage, timeline validation,
// stale review checks, output naming and the render/reuse/repair decisions.
let ready
async function load(){
  const url=new URL('./blood-delivery.wasm',import.meta.url)
  const bytes=url.protocol==='file:'?await (await import('node:fs/promises')).readFile(url):
    await fetch(url).then(r=>{
      if(!r.ok)throw Error('The local delivery engine is unavailable. Reload Studio.')
      return r.arrayBuffer()
    })
  const {instance:{exports:e}}=await WebAssembly.instantiate(bytes)
  e.__wasm_call_ctors?.()
  const encoder=new TextEncoder()
  function memory(size,use){
    const ptr=e.blood_alloc(size,16)>>>0
    if(!ptr)throw Error('The delivery engine ran out of memory.')
    try{return use(ptr)}finally{e.blood_free(ptr,size)}
  }
  function strings(fn,values,...args){
    const pieces=values.map(v=>encoder.encode(v??''))
    return memory(1+pieces.reduce((n,p)=>n+p.length,0),ptr=>{
      const input=new Uint8Array(e.memory.buffer),params=[]
      for(const p of pieces){
        input.set(p,ptr)
        params.push(ptr,p.length)
        ptr+=p.length
      }
      return fn(...params,...args)
    })
  }
  function rows(fn,input,n,...args){
    if(input.some(v=>!Number.isInteger(v)||v<0||v>0xffffffff)||
       args.some(v=>!Number.isInteger(v)||v< -2147483648||v>2147483647))
      throw Error('Review the source and timeline frame numbers.')
    return memory(4*(input.length+n),ptr=>{
      const data=new Uint32Array(e.memory.buffer,ptr,input.length+n)
      data.fill(0);data.set(input)
      const code=fn(ptr,input.length,ptr+input.length*4,n,...args)
      return {code,out:data.slice(input.length)}
    })
  }
  return {
    coverage:(ranges,...params)=>rows(e.delivery_sync,ranges.flat(),7,...params),
    plan:(clips,...params)=>rows(e.delivery_plan,clips,4+clips.length/3,...params),
    review:(hashes,version,current)=>strings(e.delivery_review,hashes,version,current),
    decide:(...values)=>strings(e.delivery_decide,values),
    stem:(name,...exists)=>strings(e.delivery_stem,[name],...exists),
    complete:e.delivery_complete
  }
}
export function openDelivery(){
  return ready??=load().catch(error=>{ready=null;throw error})
}

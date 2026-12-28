// Browser ABI for the Blood review engine. Each preview has its own unshared
// WebAssembly memory. Session state, provider envelopes and the set of legal
// source ranges are evaluated by Blood. The browser owns WebCrypto and fetch.
let compiled
const utf=new TextEncoder(),decode=new TextDecoder('utf-8',{fatal:true})
const seconds=()=>Math.floor(Date.now()/1000)
async function kernel(){
  compiled??=WebAssembly.compileStreaming(fetch(new URL('./blood-review.wasm',import.meta.url)))
    .catch(e=>{compiled=null;throw e})
  const {exports:e}=await WebAssembly.instantiate(await compiled)
  e.__wasm_call_ctors?.()
  function block(array){
    const addr=e.blood_alloc(Math.max(array.byteLength,4),16)
    if(!addr)throw Error('Review memory unavailable.')
    const view=()=>new array.constructor(e.memory.buffer,addr,array.length)
    view().set(array)
    return {args:[addr,array.length],view}
  }
  return {e,block,words:a=>block(new Uint32Array(a)),bytes:a=>block(typeof a==='string'?utf.encode(a):a)}
}
export async function reviewLines(cues,ranges){
  const {e,words}=await kernel()
  const grid=words(cues.flatMap(c=>[c.start,c.start+c.len,c.section??0]))
  const spans=words(ranges.flat()),out=words(720)
  const n=e.review_scope(...grid.args,...spans.args,...out.args)
  if(!n)throw Error('Pick a shorter range with indexed speech to review.')
  return Array.from({length:n},(_,i)=>{
    const [id,line,start,stop,section,edge]=out.view().slice(i*6,i*6+6)
    return {id,line,start,stop,section,edge,text:cues[line-1].text}
  })
}
const stale=()=>Error('This review expired or changed. Start a fresh preview.')
export async function preview(input,revision,signal){
  const {e,words,bytes}=await kernel()
  const {rows,url,model,prompt,language,total}=input
  const table=rows.flatMap(r=>[r.id,r.line,r.start,r.stop,r.section])
  const parts=rows.map(r=>utf.encode(r.text))
  let count=0
  const ends=words(parts.map(chunk=>(count+=chunk.byteLength)))
  const text=new Uint8Array(count)
  let offset=0
  for(const chunk of parts){text.set(chunk,offset);offset+=chunk.length}
  const lines=words(table),data=bytes(new Uint8Array(65536))
  const len=e.review_payload(...bytes(prompt).args,language,...lines.args,...ends.args,...bytes(text).args,...data.args)
  if(!len)throw Error('Check your selection. Allow 1,024 UTF-8 bytes for the brief, 2,048 per line, 32 KiB of text and 296 seconds per cut.')
  const payload=bytes(data.view().slice(0,len)),wire=bytes(new Uint8Array(135168))
  const size=e.review_wire(...bytes(url).args,...bytes(model).args,...payload.args,...lines.args,total,...wire.args)
  if(!size)throw Error('Choose less than the full transcript. Check your model and use an HTTPS or loopback address ending in /chat/completions.')
  const body=decode.decode(wire.view().slice(0,size))
  const nonce=crypto.randomUUID(),state=words(4096),digest=words(8),result=words(40),row=words(8)
  const current=async()=>{
    const [initial,stamp,fields]=await revision()
    if(!e.review_revision(...bytes(initial.project).args,...bytes(stamp.project).args,
      ...bytes(stamp.loaded).args,...bytes(stamp.stored).args))throw stale()
    const material=JSON.stringify([nonce,body,url,model,input.recipient,input.terms,input.grant,table,stamp,fields])
    const id=await crypto.subtle.digest('SHA-256',utf.encode(material))
    signal.throwIfAborted()
    digest.view().set(new Uint32Array(id))
    return Array.from(new Uint8Array(id),x=>x.toString(16).padStart(2,'0')).join('')
  }
  const id=await current()
  if(!e.review_prepare(...state.args,...digest.args,...lines.args,seconds()))throw stale()
  signal.addEventListener('abort',()=>e.review_cancel(...state.args),{once:true})
  return {id,body,size,
    async send(dispatch){
      await current()
      signal.throwIfAborted()
      if(!e.review_send(...state.args,...digest.args,seconds()))throw stale()
      const response=await dispatch(url,body,input.grant)
      await current()
      const content=bytes(response)
      const n=e.review_accept(...state.args,...digest.args,...content.args,...result.args,seconds())
      if(!n)throw Error('Invalid or stale suggestions. Keep your local choices or prepare a new request.')
      return Array.from({length:n},(_,i)=>Array.from(result.view().slice(i*8,i*8+8)))
    },
    async accept(index){
      await current()
      if(!e.review_apply(...state.args,...digest.args,index,...row.args,seconds()))throw stale()
      return Array.from(row.view())
    }
  }
}

// One POST to a user-configured chat-completions relay. Its operator holds
// the provider key. No cookies, referer, redirects, stream, tools or retry.
export async function request(url,body,grant,signal){
  const headers={'Content-Type':'application/json'}
  if(grant)headers.Authorization='Bearer '+grant
  const response=await fetch(url,{method:'POST',body,headers,signal,credentials:'omit',
    redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'})
  if(!response.ok||!response.body)throw Error('Review service returned HTTP '+response.status+'.')
  const reader=response.body.getReader(),buffer=new Uint8Array(65536)
  let n=0
  try{
    while(true){
      const {done,value}=await reader.read()
      if(done)break
      if(n+value.length>buffer.length)throw Error('Response too large.')
      buffer.set(value,n);n+=value.length
    }
  }finally{await reader.cancel().catch(()=>{})}
  const envelope=JSON.parse(decode.decode(buffer.subarray(0,n)))
  const choice=envelope?.choices?.[0],m=choice?.message
  if(envelope.choices?.length!==1||choice?.finish_reason!=='stop'||m?.role!=='assistant'||
    m.tool_calls||m.function_call||m.refusal||typeof m.content!=='string')throw Error('Expected one text reply.')
  return utf.encode(m.content)
}

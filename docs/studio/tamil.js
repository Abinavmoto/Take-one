// AI4Bharat IndicConformer CTC (Tamil). All executable code and model
// bytes are verified before being passed into a disposable local worker.
const dist='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/'
const base='https://huggingface.co/csndhanasekar/sherpa-onnx-indicconformer-ta-int8/resolve/a41ba03ed8e489eda5e108cb49099b7c9cf83e8b/'
export const tamilAssets=[
  {name:'ort.wasm.min.js',url:dist+'ort.wasm.min.js',bytes:48327,hash:'65e09376df69107e881b5c34d2d37aed333a366b6d941073ec518168e269b87d'},
  {name:'ort-wasm-simd-threaded.mjs',url:dist+'ort-wasm-simd-threaded.mjs',bytes:20856,hash:'30dd851d9c00622940500f71ddd2ff8820c5cb65270816080175b958705385a8'},
  {name:'ort-wasm-simd-threaded.wasm',url:dist+'ort-wasm-simd-threaded.wasm',bytes:11210254,hash:'71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4'},
  {name:'tokens.txt',url:base+'tokens.txt',bytes:3299,hash:'61c6ad5e1d4b28ebbd38853209cf169bdc4dcd62cc32d9ec5185f3530371636d'},
  {name:'model.int8.onnx',url:base+'model.int8.onnx',bytes:137563718,hash:'dfedd42ca1a143fa0f08808b6b5d8f03d1a86e904d68375b335e39417128c0de'}
]

// Split near a pause in the final two seconds, leaving at least half a
// second of context for the next window. PCM is still 48 kHz at this point.
// Return a count in 16 kHz samples to avoid accumulated rounding errors.
export function tamilWindow(src,offset,remaining){
  const rate=16000
  if(remaining<=15*rate)return remaining
  const last=Math.min(remaining-rate/2,15*rate)
  let best=last,minimum=Infinity
  for(let i=last;i>=13*rate;i-=160){
    let energy=0
    const center=(offset+i)*3
    for(let j=center-1440;j<center+1440;j+=6)energy+=src[j]*src[j]
    if(energy<minimum){best=i;minimum=energy}
  }
  return best
}

function tamilWorker(){
  let session,tokens,blood,src,dst
  function features(pcm){
    const n=Math.ceil(pcm.length/160)
    if(!n||n>1500)throw Error('Invalid speech window.')
    new Float32Array(blood.memory.buffer,src,pcm.length).set(pcm)
    if(blood.transcript_mel(src,pcm.length,dst,n*80)!==n)throw Error('Could not prepare speech features.')
    return new Float32Array(blood.memory.buffer,dst,n*80)
  }
  function decode(scores){
    const words=[],rows=scores.length/257
    let prev=256
    for(let t=0;t<rows;t++){
      let id=0
      for(let i=1;i<257;i++)if(scores[t*257+i]>scores[t*257+id])id=i
      if(id!==256&&id!==prev&&id>0){
        const tok=tokens[id],score=Math.exp(scores[t*257+id])
        if(tok.startsWith('▁')||!words.length)words.push({text:'',from:t,to:t+1,score})
        const w=words.at(-1)
        w.text+=tok.replace(/^▁/,'')
        w.to=t+1;w.score=Math.min(score,w.score)
      }
      prev=id
    }
    return {words:words.filter(w=>w.text),rows}
  }
  self.onmessage=async({data:{action,data,mjs,wasm,vocab,compiled}})=>{
    try{
      if(action==='load'){
        blood=new WebAssembly.Instance(compiled,{}).exports
        blood.__wasm_call_ctors?.()
        src=blood.blood_alloc(16000*15*4,16)
        dst=blood.blood_alloc(1500*80*4,16)
        if(!src||!dst)throw Error('No memory for speech features.')
        ort.env.wasm.numThreads=1
        ort.env.wasm.wasmPaths={
          mjs:URL.createObjectURL(new Blob([mjs],{type:'text/javascript'})),
          wasm:URL.createObjectURL(new Blob([wasm],{type:'application/wasm'}))
        }
        tokens=new TextDecoder().decode(vocab).trim().split(/\r?\n/).map(line=>line.split(' ')[0])
        session=await ort.InferenceSession.create(data,{executionProviders:['wasm']})
        self.postMessage({event:'loaded'})
      }else{
        const input=features(data),n=input.length/80
        const {logprobs}=await session.run({
          audio_signal:new ort.Tensor('float32',input,[1,80,n]),
          length:new ort.Tensor('int64',BigInt64Array.of(BigInt(n)),[1])
        })
        self.postMessage(decode(logprobs.data))
      }
    }catch(e){self.postMessage({event:'error',error:'Tamil recognition failed. '+e.message})}
  }
}

export function createTamilEngine(js){
  const url=URL.createObjectURL(new Blob([js,'\n;('+tamilWorker.toString()+')();'],{type:'text/javascript'}))
  try{return new Worker(url,{name:'Take One · Tamil'})}finally{URL.revokeObjectURL(url)}
}

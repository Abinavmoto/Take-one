import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const module=new WebAssembly.Module(readFileSync(new URL('../../docs/studio/blood-transcribe.wasm',import.meta.url)))
const e=new WebAssembly.Instance(module,{}).exports
e.__wasm_call_ctors?.()
const src=e.blood_alloc(49300*4,16)
const dst=e.blood_alloc(16000*4,16)
function decimate(input,n){
  new Float32Array(e.memory.buffer,src,input.length).set(input)
  assert.equal(e.transcript_convert(src,input.length,dst,n),n)
  return new Float32Array(e.memory.buffer,dst,n).slice()
}
function groups(values,width){
  const flat=values.flat()
  new Uint32Array(e.memory.buffer,src,flat.length).set(flat)
  assert.equal(e.transcript_group(src,flat.length,dst,values.length,width),values.length)
  return [...new Uint8Array(e.memory.buffer,dst,values.length)]
}
test('The local kernel needs no host callbacks and rejects short buffers',()=>{
  assert.deepEqual(WebAssembly.Module.imports(module),[])
  assert.equal(e.transcript_convert(src,29,dst,1),0)
  assert.equal(e.transcript_convert(src,47999,dst,16000),0)
  assert.equal(e.transcript_group(src,2,dst,1,36),0)
  assert.equal(e.transcript_group(src,0,dst,0,36),0)
})
test('DC level and sample timestamps survive 3:1 filtering and chunk boundaries',()=>{
  const input=new Float32Array(48030).fill(.25)
  assert.ok(decimate(input,16000).every(x=>Math.abs(x-.25)<1e-6))
  input.fill(0); input[15+24000]=1
  const full=decimate(input,16000)
  assert.equal(full.indexOf(Math.max(...full)),8000)
  const part1=decimate(input.subarray(0,24030),8000)
  const part2=decimate(input.subarray(24000),8000)
  assert.deepEqual(part1,full.slice(0,8000))
  assert.deepEqual(part2,full.slice(8000))
})
test('16 kHz speech retains 1 kHz energy and suppresses 12 kHz aliases',()=>{
  function rms(f){
    const signal=Float32Array.from({length:48030},(_,i)=>.5*Math.cos(i*2*Math.PI*f/48000))
    const filtered=decimate(signal,16000)
    return Math.sqrt(filtered.reduce((s,x)=>s+x*x,0)/filtered.length)
  }
  assert.ok(rms(1000)>.34)
  assert.ok(rms(12000)<.01)
})
test('Timestamped words break on pauses, long captions and the final word',()=>{
  assert.deepEqual(groups([[0,8,5],[9,17,6],[31,35,4]],38),[0,1,1])
  assert.deepEqual(groups([[0,8,5],[9,17,6],[18,35,4]],10),[1,1,1])
  assert.deepEqual(groups([[0,41,5],[41,78,6],[79,106,4]],38),[0,1,1])
  assert.deepEqual(groups([[0,2,96]],29),[1])
})
test('Filler proposals preserve neighboring speech, skip overlaps and reject implausible spans',()=>{
  function propose(triples){
    const input=triples.flat()
    new Uint32Array(e.memory.buffer,src,input.length).set(input)
    const cuts=new Uint32Array(e.memory.buffer,dst,triples.length*2)
    cuts.fill(0)
    const n=e.transcript_fillers(src,input.length,dst,cuts.length)
    return [n,[...cuts]]
  }
  assert.deepEqual(propose([[0,6,0],[6,14,1],[14,30,0]]),[1,[0,0,7,13,0,0]])
  assert.deepEqual(propose([[3,8,1],[11,23,1]]),[2,[3,8,11,23]])
  for(const words of [[[1,3,1]],[[2,33,1]],[[2,13,1],[12,20,0]],[[4,14,0],[13,24,1]]]){
    assert.equal(propose(words)[0],0)
  }
  assert.equal(e.transcript_fillers(src,3,dst,1),0)
})
test('Blood NeMo frontend returns 80 normalized bands with 10 ms temporal hops',()=>{
  const n=100
  assert.equal(e.transcript_mel(src,0,dst,0),0)
  assert.equal(e.transcript_mel(e.blood_alloc(240001*4,16),240001,e.blood_alloc(1501*80*4,16),1501*80),0)
  assert.equal(e.transcript_mel(src,n*160,dst,80),0)
  const pcm=new Float32Array(e.memory.buffer,src,n*160)
  for(let j=0;j<pcm.length;j++)pcm[j]=.8*Math.sin(2*Math.PI*440*j/16000)*(j/pcm.length)
  assert.equal(e.transcript_mel(src,pcm.length,dst,n*80),n)
  const out=new Float32Array(e.memory.buffer,dst,n*80)
  for(let m=0;m<80;m++){
    const band=out.subarray(m*n,(m+1)*n)
    assert.ok(Math.abs(band.reduce((sum,x)=>sum+x,0)/n)<.01)
    assert.ok(Math.abs(band.reduce((sum,x)=>sum+x*x,0)/(n-1)-1)<.01)
  }
})
test('Long Tamil recordings split near a quiet gap and keep short tails intact',async()=>{
  const {tamilWindow}=await import('../../docs/studio/tamil.js')
  const rate=16000,pcm=new Float32Array(31*48000).fill(.5)
  pcm.fill(0,14*48000-2000,14*48000+2000)
  const first=tamilWindow(pcm,0,31*rate)
  assert.ok(Math.abs(first-14*rate)<=160)
  assert.equal(tamilWindow(pcm,first,13*rate),13*rate)
  assert.ok(tamilWindow(pcm,first,15*rate+1)<=14.5*rate+1)
})

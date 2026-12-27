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

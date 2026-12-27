// Run with Node 22+. The optional fixture directory comes from train.py.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import { detectSpeech } from '../../docs/studio/autoedit.js'
const asset = name => new URL('../../docs/studio/'+name,import.meta.url)
const files = ['speech.json','blood-speech.wasm'].map(n=>asset(n).href)
globalThis.fetch = async u => {
  assert(files.includes(u.href), 'unexpected external request')
  return new Response(fs.readFileSync(u))
}
const code = new WebAssembly.Module(fs.readFileSync(asset('blood-speech.wasm')))
assert.deepEqual(WebAssembly.Module.imports(code), [])
const stream = (pcm, rate=8000) => ({
  sampleRate: rate, length: pcm.length, numberOfChannels: 1, getChannelData: () => pcm
})
let signal = new AbortController()
signal.abort()
await assert.rejects(detectSpeech(stream(new Float32Array(1000)), {signal: signal.signal}), {name:'AbortError'})
for (const seconds of [0,.1,1,5]) {
  const result = await detectSpeech(stream(new Float32Array(seconds*48000), 48000))
  assert.equal(result.removed,0)
  assert.deepEqual(result.segments,[])
}
await assert.rejects(detectSpeech(stream(new Float32Array(4000), 4000)))
const fixtures = process.argv[2]
if (fixtures) {
  const data = f => { const b=fs.readFileSync(path.join(fixtures,f+'.f32')); return new Float32Array(b.buffer,b.byteOffset,b.byteLength/4) }
  const input = data('input'), expected = data('predicted')
  const w = Float32Array.from(JSON.parse(fs.readFileSync(asset('speech.json'))).weights)
  const e = new WebAssembly.Instance(code,{}).exports
  e.__wasm_call_ctors?.()
  const weights = e.blood_alloc(w.byteLength,16), frame = e.blood_alloc(1024,16)
  assert(weights && frame)
  new Float32Array(e.memory.buffer,weights,w.length).set(w)
  const view = new Float32Array(e.memory.buffer,frame,256)
  assert.equal(input.length,256*expected.length)
  let maxError=0
  for(let i=0; i<expected.length;i++) {
    view.set(input.subarray(256*i,256*(i+1)))
    const z=e.speech_score(frame,1024,weights,w.byteLength)
    const p=1/(1+Math.exp(-z))
    maxError=Math.max(maxError, Math.abs(p-expected[i]))
    assert.equal(p>=.5, expected[i]>=.5)
  }
  console.log('Inference parity',expected.length,'frames. Max error',maxError)
  assert(maxError<.001)
  const pc=new Float32Array(8000*60)
  // Use real speech frames in islands of synthetic silence. No audio is published.
  for (let second=1;second<60;second+=3) pc.set(input.subarray(0,8000).map(v=>v*.04),second*8000)
  const start=performance.now()
  const result=await detectSpeech(stream(pc))
  console.log('60s fixture',performance.now()-start,'ms',result.segments.length,'segments,',result.removed,'removed')
  assert.equal(result.segments.length,20)
  for (let j=0;j<20;j++) {
    const range=result.segments[j]
    assert(Math.abs(range.start-(1+j*3))<.25)
    assert(Math.abs(range.end-(2+j*3))<.25)
  }
}

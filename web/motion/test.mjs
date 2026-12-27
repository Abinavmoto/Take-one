import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
const module=new WebAssembly.Module(await readFile(new URL('../../docs/studio/blood-motion.wasm',import.meta.url)))
assert.deepEqual(WebAssembly.Module.imports(module),[])
const e=new WebAssembly.Instance(module).exports
e.__wasm_call_ctors?.()
const addr=e.blood_alloc(1024,16),out=new Float32Array(e.memory.buffer,addr,208)
const pose=(at,len,n=3)=>e.motion_pose(addr,208,at,len,n)
for(const len of [21,24,60,120]){
  for(const t of [0,Math.floor(len/2),len-1]){
    assert.equal(pose(t,len),25)
    assert.equal(out[6],t===Math.floor(len/2)?1:0)
  }
}
assert.equal(pose(0,0),0)
assert.equal(pose(1,100,65),0)
assert.equal(pose(43,120,64),208)
const src=new Float32Array(e.memory.buffer,addr+832,3)
src.set([-5,0,15])
assert.equal(e.motion_chart(addr+832,3,addr,208),3)
assert.deepEqual([out[8],out[18],out[21],out[24]],[.75,1,.75,0])
src.fill(0)
e.motion_chart(addr+832,3,addr,208)
assert.equal(out[18],1)
for(const [w,h] of [[1920,1080],[1080,1920]]){
  e.motion_leader(addr,208,w,h,.25,.5,.75,.5,380)
  assert.deepEqual([out[8],out[9],out[12],out[13]],[w/4,h/2,w*.75,h/2])
}
console.log('Motion WASM tests passed')

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {meshFor,part,preset,openSolids,objText,types} from '../../docs/studio/solid.js'
import {parseOBJ} from '../../docs/studio/model.js'
const wasm=fs.readFileSync(new URL('../../docs/studio/blood-form.wasm',import.meta.url))
assert.equal(WebAssembly.Module.imports(new WebAssembly.Module(wasm)).length,0)
await openSolids(wasm)
const span=(v,j)=>{const arr=v.filter((_,i)=>i%3===j);return Math.max(...arr)-Math.min(...arr)}
for(const k of Object.keys(types))test(k+' is a finite closed solid',()=>{
  const d={parts:[part(k)]},m=meshFor(d)
  assert(m.vertices.length>0&&m.vertices.every(Number.isFinite))
  assert.equal(m.materials.length,m.indices.length/3)
  assert.equal(meshFor(d),m)
  const directed=new Map()
  for(let i=0;i<m.indices.length;i+=3){
    const ring=m.indices.slice(i,i+3)
    assert.equal(new Set(ring).size,3)
    for(let j=0;j<3;j++){
      const a=ring[j],b=ring[(j+1)%3],key=[Math.min(a,b),Math.max(a,b)].join(',')
      const prev=directed.get(key)||[0,0]
      directed.set(key,[prev[0]+1,prev[1]+Math.sign(a-b)])
    }
  }
  for(const [,v] of directed)assert.deepEqual(v,[2,0])
  assert.deepEqual(parseOBJ(objText(d)).indices,m.indices)
})
test('transformed box and array keep metric dimensions',()=>{
  const m=meshFor({parts:[part('box',{width:12,height:22,depth:17,rz:90,x:10,copies:2,pitch:40})]})
  for(const [i,n] of [122,12,17].entries())assert(Math.abs(span(m.vertices,i)-n)<.001)
  assert.equal(m.indices.length,96)
})
test('invalid sketch and bore are rejected',()=>{
  assert.throws(()=>meshFor({parts:[part('lathe',{points:[[0,0],[9,9],[9,0],[0,9]]})]}))
  assert.throws(()=>meshFor({parts:[part('tube',{bore:55})]}))
})
test('the example assemblies load with multiple materials',()=>{
  for(const name of ['drive','coil']){
    const scene=preset(name),mesh=meshFor(scene)
    assert.equal(mesh.ranges.length,scene.parts.length)
    assert(new Set(mesh.materials).size>2)
    console.log(name,mesh.vertices.length/3,'vertices',mesh.indices.length/3,'triangles')
  }
})

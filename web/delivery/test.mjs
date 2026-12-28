import assert from 'node:assert/strict'
import test from 'node:test'
import {openDelivery} from '../../docs/studio/delivery.js'

const e=await openDelivery()
test('Signed camera/microphone timing measures only retained frames',()=>{
  const keep=[[0,30],[45,60]]
  const {code,out}=e.coverage(keep,60,60,10,60,-15)
  assert.equal(code,4)
  assert.deepEqual([...out],[45,35,30,10,0,0,15])
  assert.equal(e.coverage(keep,60,15,30,0,0).code,2)
  assert.equal(e.coverage(keep,60,0,0,10,-15).code,3)
  assert.equal(e.coverage([[30,37],[36,40]],60,0,0,0,0).code,0)
  assert.equal(e.coverage([[107999,108050]],216000,52,107998,60,107990).code,1)
  assert.throws(()=>e.coverage([[0.1,10]],60,0,0,0,0))
})
test('Timeline bounds, caption times and native delivery presets',()=>{
  const clips=[0,2,28,0,108000,2,1,0,12,136000,216000,1,1,12,18,136024,216000,1]
  const {code,out}=e.plan(clips,1080,1,0)
  assert.equal(code,1)
  assert.deepEqual([...out],[1080,1920,30,1,136000,136012,136024,136042,0,0])
  assert.deepEqual([...e.plan(clips,720,0,1).out.slice(0,2)],[1280,720])
  assert.equal(e.plan(clips.with(5,2|8|16),360,0,0).out[3],1)
  for(const flags of [2|4,2|8,2|8|16|32])assert.equal(e.plan(clips.with(5,flags),360,0,0).out[3],0)
  assert.equal(e.plan(clips,480,0,0).code,0)
  assert.equal(e.plan(clips.with(13,11),1080,0,0).code,2)
  assert.equal(e.plan(clips.with(15,215999),1080,0,0).code,2)
  assert.equal(e.plan(clips.slice(0,6),1080,1,0).code,3)
  const size=2**32+1024
  assert.equal(e.complete(1920,1080,30,1920,1080,30,size,size),1)
  assert.equal(e.complete(1920,1080,30,1920,1080,30,size,1024),0)
  assert.equal(e.complete(1920,1080,30,1080,1920,30,size,size),0)
})
test('Review belongs to an exact snapshot, current stored content, version and approval',()=>{
  const hashes=Array(5).fill('draft')
  assert.equal(e.review(hashes,4,4),1)
  assert.equal(e.review(hashes,4,6),0)
  for(const i of hashes.keys())assert.equal(e.review(hashes.with(i,'changed'),4,4),0)
  assert.equal(e.review(Array(5).fill(''),1,1),0)
})
test('Receipt verification separates render, reuse and sidecar repairs',()=>{
  const evidence=['job','job','movie','movie','json','json']
  assert.equal(e.decide(...evidence),2)
  assert.equal(e.decide(...evidence.with(1,'another source')),1)
  assert.equal(e.decide(...evidence.with(3,'other')),1)
  assert.equal(e.decide(...evidence.with(5,'')),3)
  assert.equal(e.decide(...evidence.with(5,'changed')),3)
  assert.equal(e.stem('story-00-01-tall-1080-balanced',0,0,0),1)
  assert.equal(e.stem('story-00-01-tall-1080-balanced',0,1,0),2)
  for(const invalid of ['../movie','name\\other','a:b',''])assert.equal(e.stem(invalid),0)
})

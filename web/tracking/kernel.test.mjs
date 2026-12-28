import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createTracker,trackSource,shotChange,trackingSegments} from '../../docs/studio/tracking.js'

const bytes=await readFile(new URL('../../docs/studio/blood-tracking.wasm',import.meta.url))
const w=192,h=108
const seed={x:.25,y:.5,w:36/w,h:24/h}
function frame(x=48,bg=20){
  const data=new Uint8ClampedArray(w*h*4)
  data.fill(bg)
  if(x!==null)for(let j=42;j<66;j++)for(let i=0;i<36;i++){
    const start=(w*j+x-18+i)*4
    data.fill((i+j)%7?220:120,start,start+3)
  }
  return data
}

test('Covryn state and confidence gates match the video preset',async()=>{
  const {instance:{exports:e}}=await WebAssembly.instantiate(bytes)
  e.__wasm_call_ctors?.()
  const p=e.blood_alloc(96,16),z=e.blood_alloc(40,16)
  const state=new Float64Array(e.memory.buffer,p,12)
  const detect=new Float64Array(e.memory.buffer,z,5)
  state.fill(0)
  function update(x,score,dt=.2){
    detect.set([x,50,40,30,score])
    return e.tracking_covryn(p,12,z,5,dt,1,5)
  }
  assert.equal(update(100,.59),0)
  assert.equal(update(100,.6),1)
  assert.deepEqual([...state],[100,0,50,0,40,30,4,0,40000,4,1,0])
  assert.equal(update(105,.9),2)
  // Pxx = 4 + .2² × 40000 + 900 × .2³ / 3. Pvx = 8000 + 18
  assert.ok(Math.abs(state[0]-(100+5*1606.4/1610.4))<1e-9)
  assert.ok(Math.abs(state[1]-5*8018/1610.4)<1e-9)
  assert.equal(update(110,.25),2) // weak match allowed on confirmed track
  assert.equal(update(350,1),3) // outlier
  assert.equal(update(120,.35),3) // weak match after loss
  assert.equal(update(125,.8),2) // high confidence reactivation
  assert.equal(update(150,0,1.51),0)
  assert.equal(state[10],0)
})

test('manual tracking follows a moving pattern and stops at a cut',async()=>{
  const t=await createTracker(w,h,seed,bytes)
  for(let i=0;i<15;i++){
    const x=48+5*i
    const p=t.step(frame(x),120+6*i)
    assert.equal(p.at,120+6*i)
    assert.ok(Math.abs(p.x*w-x)<.02)
    assert.equal(p.y,.5)
    assert.equal(p.confidence,1)
  }
  assert.equal(t.step(frame(null,250),210).confidence,0)
  assert.equal(t.step(frame(125,250),216).confidence,0)
  assert.deepEqual(t.cuts,[210])
})

test('automatic tracking selects visual detail and reacquires on a new shot',async()=>{
  const t=await createTracker(w,h,null,bytes)
  const blank=t.step(frame(null),0)
  assert.equal(blank.confidence,0)
  const first=t.step(frame(),6)
  assert.ok(first.confidence>.5&&Math.abs(first.x*w-48)<20)
  const moved=t.step(frame(54),12)
  assert.ok(Math.abs((moved.x-first.x)*w-6)<1)
  const other=t.step(frame(148,245),18)
  assert.ok(Math.abs(other.x*w-148)<24&&other.confidence>.5)
  assert.deepEqual(t.cuts,[18])
})

test('bounds, monotonic frames and cancellation',async()=>{
  await assert.rejects(createTracker(20,h,seed,bytes),RangeError)
  await assert.rejects(createTracker(w,h,{...seed,x:Infinity},bytes),RangeError)
  const t=await createTracker(w,h,seed,bytes)
  assert.throws(()=>t.step(new Uint8Array(12),0),RangeError)
  t.step(frame(),2)
  assert.throws(()=>t.step(frame(),2),RangeError)
  await assert.rejects(trackSource({kind:'audio'}),/video/)
  await assert.rejects(trackSource({},{signal:AbortSignal.abort()}),{name:'AbortError'})
})

test('manual reacquisition needs the original patch near its last reliable position in this shot',async()=>{
  const t=await createTracker(w,h,seed,bytes)
  // Move farther than the search radius from the seed, then hide for
  // longer than Covryn's 1.5-second lost-track retention.
  for(let i=0;i<10;i++)assert.ok(t.step(frame(48+5*i),6*i).confidence>.8)
  for(let i=10;i<21;i++)assert.equal(t.step(frame(null),6*i).confidence,0)
  assert.equal(t.step(frame(48),126).confidence,0) // distractor at the initial coordinates
  const returned=t.step(frame(96),132)
  assert.equal(returned.confidence,1)
  assert.equal(returned.x*w,96)
  assert.equal(t.step(frame(98),138).confidence,1)
  assert.equal(t.step(frame(null,250),144).confidence,0)
  assert.equal(t.step(frame(98),150).confidence,0)
  assert.deepEqual(t.cuts,[144,150])
})

test('similar colours still count as a cut when the layout jumps',()=>{
  const wide=new Uint8ClampedArray(w*h*4)
  const close=new Uint8ClampedArray(w*h*4)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(y*w+x)*4
    const bed=y>28&&y<92
    wide.set(bed?[168,172,170,255]:[92,94,98,255],i)
    close.set(bed&&x>36&&x<150?[168,172,170,255]:[92,94,98,255],i)
  }
  for(let y=46;y<70;y++)for(let x=78;x<114;x++)wide.set([230,230,226,255],(y*w+x)*4)
  for(let y=30;y<86;y++)for(let x=60;x<132;x++)close.set([230,230,226,255],(y*w+x)*4)
  assert.equal(shotChange(wide,wide,w,h),false)
  assert.equal(shotChange(wide,close,w,h),true)
  const moved=wide.slice()
  for(let y=46;y<70;y++)for(let x=82;x<118;x++)moved.set([230,230,226,255],(y*w+x)*4)
  assert.equal(shotChange(wide,moved,w,h),false)
})

test('segment summary marks tracked, lost and cut samples',()=>{
  const path=[
    {at:0,confidence:1},{at:6,confidence:.9},{at:12,confidence:0},{at:18,confidence:0}
  ]
  assert.deepEqual(trackingSegments(path,[12]),[
    {start:0,end:6,status:'tracked'},
    {start:12,end:12,status:'cut'},
    {start:18,end:18,status:'lost'}
  ])
})

test('an unconfirmed manual selection also needs a visual match after a gap',async()=>{
  const t=await createTracker(w,h,seed,bytes)
  t.step(frame(),0)
  for(let i=1;i<=4;i++)assert.equal(t.step(frame(null),i*6).confidence,0)
  const weak=frame(50).map(v=>v>20?v-40:v)
  assert.equal(t.step(weak,30).confidence,0)
  assert.equal(t.step(frame(50),36).confidence,1)
})

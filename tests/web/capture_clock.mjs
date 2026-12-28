import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {CaptureClock,prepareCapture} from '../../docs/studio/sync.js'

const binary=readFileSync(new URL('../../docs/studio/blood-capture.wasm',import.meta.url))
assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(binary)),[])
await prepareCapture(binary)

const rate=48000,start=3123
function packet(at,value=.25,n=480,channels=1){
  return {timestamp:Math.round((start*1000)+at*1e6/rate),numberOfFrames:n,numberOfChannels:channels,sampleRate:rate,
    copyTo(dest,{planeIndex}){dest.fill(planeIndex?-value:value,0,n)}}
}
async function finish(clock,end){
  const {blob,sync}=clock.finish(start+end*1000)
  const data=await blob.arrayBuffer()
  const view=new DataView(data)
  assert.equal(view.getUint32(4,true),data.byteLength-8)
  assert.equal(view.getUint32(24,true),rate)
  assert.equal(view.getUint32(40,true),data.byteLength-44)
  return {samples:new Int16Array(data,44),sync}
}

test('delayed microphone packet, 350 ms dropout and trailing silence keep their capture positions',async()=>{
  const clock=new CaptureClock(start)
  clock.add(packet(2400),start+900)
  clock.add(packet(19680,.75),start+910)
  const {samples,sync}=await finish(clock,.5)
  assert.equal(samples.length,rate/2)
  assert.equal(sync.missing,.35)
  assert.equal(sync.offset,.05)
  assert.equal(sync.tail,.08)
  for(let i=0;i<samples.length;i++)assert.equal(samples[i],i<2400?0:i<2880?8192:i<19680?0:i<20160?24576:0)
})
test('duplicate packets do not shift the next channel impulse',async()=>{
  const c=new CaptureClock(start)
  for(const i of [0,0,480,960])c.add(packet(i,i===0?.5:.25,480,2),start+200)
  const {samples,sync}=await finish(c,.03)
  assert.equal(sync.overlap,.01)
  assert.equal(samples.length,2880)
  assert.deepEqual([...samples.slice(958,962)],[16384,-16384,8192,-8192])
})
test('relative timestamp epoch is normalized, absolute time is not inferred from delayed callbacks',async()=>{
  const c=new CaptureClock(start)
  for(let i=0;i<10;i++){
    const frame=packet(480*i)
    frame.timestamp-=start*1000
    c.add(frame,start+i*28+1000)
  }
  const {samples,sync}=await finish(c,.1)
  assert.equal(sync.clock,'relative timestamps')
  assert.equal(samples[0],8192)
  assert.equal(samples.at(-1),8192)
})
test('minute capture with 500 ppm drift retains final impulse within two milliseconds',async()=>{
  const c=new CaptureClock(start)
  const times=[]
  for(let i=0;i<5997;i++){
    const at=Math.round(i*480*1.0005)
    if(i%500===0)times.push(at)
    c.add(packet(at,i%500===0?.5:0),start+at/48+70)
  }
  const {samples}=await finish(c,60)
  assert.equal(samples.length,rate*60)
  let worst=0
  for(const at of times){
    const actual=samples.indexOf(16384,Math.max(0,at-240))
    worst=Math.max(worst,Math.abs(at-actual))
    assert.ok(Math.abs(at-actual)<=96)
  }
  console.log('60 s marker error',worst,'samples',worst/48,'ms')
})
test('reject oversized or malformed packet timestamps before allocating memory',()=>{
  const c=new CaptureClock(start,10000)
  c.add(packet(0),start)
  assert.throws(()=>c.add(packet(100000000),start),/size/)
  assert.throws(()=>c.add({...packet(0),timestamp:NaN}),/Invalid/)
})

test('Stop drains an in-flight audio packet and discards samples beyond the common endpoint',async()=>{
  const {packetCapture}=await import('../../docs/studio/sync.js')
  const globals={AudioData:globalThis.AudioData,MediaStreamTrackProcessor:globalThis.MediaStreamTrackProcessor}
  let deliver,closed=0,cancelled=0
  try{
    globalThis.AudioData=class {copyTo(){}}
    globalThis.MediaStreamTrackProcessor=class {
      readable={getReader:()=>({
        read:()=>new Promise(resolve=>{deliver=value=>resolve({value,done:false})}),
        cancel:async()=>{cancelled++}
      })}
    }
    const input=packetCapture({},()=>{},assert.fail)
    input.start(start)
    assert.equal(input.missingSeconds,0)
    deliver({...packet(0),close:()=>closed++})
    await Promise.resolve()
    assert.equal(input.missingSeconds,0)
    const stopped=input.stop(start+15,false)
    deliver({...packet(480,.5),close:()=>closed++})
    const result=await stopped
    const pcm=new Int16Array(await result.blob.arrayBuffer(),44)
    assert.equal(pcm.length,720)
    assert.equal(pcm.at(-1),16384)
    assert.equal(closed,2)
    assert.equal(cancelled,1)
    const delayed=packetCapture({},()=>{},assert.fail)
    delayed.start(start)
    deliver({...packet(0),close:()=>closed++})
    await Promise.resolve()
    assert.equal(delayed.missingSeconds,0)
    deliver({...packet(5760),close:()=>closed++})
    await Promise.resolve()
    assert.equal(delayed.missingSeconds,.11)
    const take=await delayed.stop(start+130,false)
    assert.equal(take.sync.missing,.11)
    assert.equal(closed,4)
    assert.equal(cancelled,2)
  }finally{
    for(const [key,value] of Object.entries(globals)){
      if(value===undefined)delete globalThis[key]
      else globalThis[key]=value
    }
  }
})

test('peak and real gap diagnostics come from received samples, including right-only stereo',async()=>{
  const c=new CaptureClock(start)
  const a=packet(0,.25,480,2)
  a.copyTo=(dest,{planeIndex})=>dest.fill(planeIndex ? .25 : 0)
  c.add(a,start)
  assert.equal(c.level,.5)
  assert.equal(c.level,0)
  c.add(packet(5280,1,480,2),start+120)
  const {samples,sync}=await finish(c,.15)
  assert.equal(samples[0],0)
  assert.equal(samples[1],8192)
  assert.equal(samples[5280*2],32767)
  assert.equal(samples[5280*2+1],-32768)
  assert.equal(sync.gapCount,1)
  assert.equal(sync.longestGap,.1)
  assert.equal(sync.missingSeconds,.13)
  assert.equal(sync.issue,1)
})

test('a failed host transfer cannot consume the preceding valid recording',async()=>{
  const c=new CaptureClock(start)
  c.add(packet(0),start)
  assert.throws(()=>c.add({...packet(480),copyTo(){throw Error('device disconnected')}}),/disconnected/)
  const {samples,sync}=await finish(c,.02)
  assert.equal(sync.packets,1)
  assert.equal(sync.tail,.01)
  assert.ok(samples.slice(0,480).every(n=>n===8192))
  assert.ok(samples.slice(480).every(n=>n===0))
})

test('several full PCM blocks, a long gap, and the final partial block are byte exact',async()=>{
  const c=new CaptureClock(start)
  c.add(packet(0,.5,96000,2),start+2000)
  c.add(packet(192000,.75,96000,2),start+6000)
  const {samples,sync}=await finish(c,5.5)
  assert.equal(sync.missing,2)
  assert.equal(samples.length,528000)
  assert.ok(samples.subarray(0,192000).every((n,i)=>n===(i%2?-16384:16384)))
  assert.ok(samples.subarray(192000,384000).every(n=>!n))
  assert.ok(samples.subarray(384000).every((n,i)=>n===(i%2?-24576:24576)))
})

test('Blood rejects truncated, compressed, channel-mismatched or short WAV, including one sample short',async()=>{
  const {replacementPlan}=await import('../../docs/studio/sync.js')
  const clock=new CaptureClock(start)
  clock.add(packet(0,.5,rate),start+1000)
  const {blob}=clock.finish(start+1000)
  const original={length:rate,sampleRate:rate,numberOfChannels:1}
  const plan=await replacementPlan(blob,original)
  const clips=[{src:'mic',off:0,len:12},{src:'video',off:0,len:30},{src:'mic',off:12,len:18}]
  assert.deepEqual(plan(original,clips,'mic'),[clips[0],clips[2]])
  assert.throws(()=>plan({...original,length:rate-1},clips,'mic'),/short/)
  assert.throws(()=>plan(original,[{src:'mic',off:0,len:31}],'mic'),/short/)
  await assert.rejects(replacementPlan(blob.slice(0,-1),original),/PCM WAV/)
  const compressed=new Uint8Array(await blob.arrayBuffer())
  compressed[20]=3
  await assert.rejects(replacementPlan(new Blob([compressed]),original),/PCM WAV/)
  await assert.rejects(replacementPlan(blob,{...original,numberOfChannels:2}),/channel/)
  await assert.rejects(replacementPlan(blob,{...original,length:rate+1}),/short/)
})

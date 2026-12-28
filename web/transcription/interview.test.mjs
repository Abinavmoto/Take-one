import test from 'node:test'
import assert from 'node:assert/strict'
import {
  deleteWindows,indexInterview,interviewWindows,loadWindows,speechKey,speechSpans
} from '../../docs/studio/interview-index.js'

const key=speechKey('fixture')
const asset={len:2*3600+30}
const pcm=new Float32Array(126*48000)
pcm[12*1600]=.25
const audioBuffer=(len,data=pcm)=>{
  const samples=data.subarray(0,len*1600)
  return {sampleRate:48000,length:samples.length,numberOfChannels:1,getChannelData:()=>samples}
}
function harness(){
  const state={opens:0,closes:0,runs:0,reads:[],released:0}
  const rows=new Map()
  const db={
    exclusive:(k,run)=>run(),
    write:async r=>rows.set(r.window.start,structuredClone(r)),
    read:async k=>structuredClone([...rows.values()].filter(r=>r.key===k)),
    clear:async k=>rows.clear()
  }
  const audio={
    async readInterviewAudio(a,start,len){
      state.reads.push([start,len])
      return {reader:'fixture',buffer:audioBuffer(len)}
    },
    closeInterviewAudio(){state.released++}
  }
  async function open(){
    state.opens++
    return {
      close(){state.closes++},
      async run(sources){
        state.runs++
        const words=sources.map(({clip})=>({start:clip.start,end:clip.start+3,text:'try',score:.95}))
        return {words,cues:words.map(w=>({start:w.start,len:3,text:w.text,source:{}}))}
      }
    }
  }
  const deps={db,open,audio}
  const run=(options={},a=asset)=>indexInterview(a,{key,...options},deps)
  return {deps,state,rows,run}
}

test('2h and 8h clocks use absolute frames, padded cores and exact EOF',()=>{
  const plan=interviewWindows(216000)
  assert.equal(plan.length,60)
  assert.deepEqual(plan[0],{start:0,end:3600,from:0,to:3690})
  assert.deepEqual(plan[30],{start:108000,end:111600,from:107910,to:111690})
  assert.deepEqual(plan.at(-1),{start:212400,end:216000,from:212310,to:216000})
  assert.equal(plan.reduce((n,w)=>n+w.to-w.from,0),7554*30)
  assert.equal(interviewWindows(864000).length,240)
  for(const len of [0,-10,1.5,NaN,864001])assert.throws(()=>interviewWindows(len))
  assert.notEqual(key,speechKey('other'))
  assert.notEqual(key,speechKey('fixture','ta'))
  assert.throws(()=>speechKey('fixture','auto'))
})

test('Sustained digital silence leaves 500 ms guards without changing source positions',()=>{
  const data=new Float32Array(7*48000)
  assert.deepEqual(speechSpans(data,10),[])
  data[0]=2/32768
  data[40*1600]=.5  // short internal pause
  data[data.length-1]=-.3
  const clips=speechSpans(data,900)
  assert.deepEqual(clips.map(c=>[c.off,c.start,c.len]),[[0,900,56],[194,1094,16]])
})

test('Checkpoints commit before pause, resume only missing cores and reuse one warm model',async()=>{
  const {run,rows,state,deps}=harness()
  const first=await run({shouldPause:()=>rows.size===1,onWindow:w=>assert.ok(rows.has(w.start))})
  assert.equal(first.paused,true)
  assert.equal(rows.size,1)
  assert.deepEqual(state.reads,[[0,3690]])
  const fractions=[]
  const complete=await run({progress:(message,f)=>fractions.push(f)})
  assert.equal(complete.paused,false)
  assert.deepEqual(complete.failures,[])
  assert.deepEqual(state.reads,[[0,3690],[3510,3720],[7110,120]])
  assert.equal(fractions.at(-1),1)
  const again=await run({onWindow:()=>assert.fail('Repeated checkpoint')})
  assert.deepEqual(again.windows,complete.windows)
  assert.deepEqual(again.windows[0].cues,[{start:0,len:3}])
  assert.equal(state.opens,2)
  assert.equal(state.closes,2)
  assert.equal(state.runs,3)
  await deleteWindows(key,deps.db)
  assert.deepEqual(await loadWindows(key,deps.db),[])
})

test('Abort during reading releases resources and retains only durable intervals',async()=>{
  const {run,rows,state,deps}=harness()
  const control=new AbortController()
  const read=deps.audio.readInterviewAudio
  deps.audio.readInterviewAudio=(a,start,len)=>{
    if(start)control.abort()
    return read(a,start,len)
  }
  await assert.rejects(run({signal:control.signal}),{name:'AbortError'})
  assert.equal(rows.size,1)
  assert.equal(state.closes,1)
  assert.equal(state.released,1)
  deps.audio.readInterviewAudio=read
  assert.equal((await run()).windows.length,3)
  assert.deepEqual(state.reads.map(r=>r[0]),[0,3510,3510,7110])
})

test('A corrupt checkpoint is ignored and replaced without touching healthy neighbors',async()=>{
  const {run,rows,state,deps}=harness()
  const clean=await run()
  rows.get(3600).window.words[0].text='undetected?'
  assert.deepEqual((await loadWindows(key,deps.db)).map(w=>w.start),[0,7200])
  assert.deepEqual(await run(),clean)
  assert.equal(state.runs,4)
  rows.get(0).window.words[0].end=864000
  assert.deepEqual((await loadWindows(key,deps.db)).map(w=>w.start),[3600,7200])
})

test('A truncated interval retries twice, leaves a visible gap and can recover later',async()=>{
  const {run,state,deps}=harness()
  const read=deps.audio.readInterviewAudio
  deps.audio.readInterviewAudio=(a,start,len)=>read(a,start,len-(start===3510?1:0))
  const partial=await run()
  assert.equal(partial.failures.length,1)
  assert.equal(partial.failures[0].start,3600)
  assert.match(partial.failures[0].error,/complete/)
  assert.deepEqual(partial.windows.map(w=>w.start),[0,7200])
  assert.equal(state.reads.length,5)
  assert.equal(state.opens,1)
  deps.audio.readInterviewAudio=read
  assert.equal((await run()).windows.length,3)
  assert.equal(state.reads.length,6)
})

test('Confirmed silence does not initialize speech, while an unavailable pack stops immediately',async()=>{
  const {run,state,deps}=harness()
  const read=deps.audio.readInterviewAudio
  deps.audio.readInterviewAudio=async(a,start,len)=>({reader:'fixture',buffer:audioBuffer(len,new Float32Array(len*1600))})
  const quiet=await run({}, {len:21})
  assert.equal(quiet.windows[0].silent,true)
  assert.equal(state.opens,0)
  deps.audio.readInterviewAudio=read
  deps.open=()=>{throw Error('Missing model')}
  await assert.rejects(run(),/Missing model/)
  assert.equal(state.reads.length,1)
})

test('Quota errors stop indexing, release the model and leave no partial row',async()=>{
  const {run,rows,state,deps}=harness()
  deps.db.write=()=>{throw new DOMException('No space','QuotaExceededError')}
  await assert.rejects(run(),{name:'QuotaExceededError'})
  assert.equal(rows.size,0)
  assert.equal(state.reads.length,1)
  assert.equal(state.closes,1)
})

test('Invalid recognition is retried with a fresh worker before persisting any tokens',async()=>{
  const {run,state,deps}=harness()
  const open=deps.open
  deps.open=async()=>{
    const session=await open()
    if(state.opens===1)session.run=async()=>({words:[{start:1,end:999999,text:'invalid'}],cues:[]})
    return session
  }
  const result=await run()
  assert.equal(result.windows.length,3)
  assert.equal(state.opens,2)
  assert.equal(state.closes,2)
  assert.equal(state.reads.length,4)
  assert.equal(result.windows[0].words[0].text,'try')
})

test('Opus rounding just over one PCM16 unit stays silent, quiet signals remain',()=>{
  const samples=new Float32Array(5*48000).fill(3.0517632694682106e-5)
  assert.deepEqual(speechSpans(samples,0),[])
  samples[2*48000]=2/32768
  const [speech]=speechSpans(samples,0)
  assert.equal(speech.start,45)
  assert.equal(speech.len,31)
})

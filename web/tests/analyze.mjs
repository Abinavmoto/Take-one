import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {analyzeSources,pictureStats,speechFrames} from '../../docs/studio/analyze.js'
import {media} from '../../docs/studio/media.js'

test('Static cuts count as novelty, movement within a shot as action',()=>{
  const black=new Uint8Array(64),grey=new Uint8Array(64).fill(120)
  const cut=pictureStats(grey,grey,black,8,8)
  assert.equal(cut.motion,0)
  assert.equal(cut.change,1000)
  assert.equal(cut.exposure,1000)
  assert.equal(pictureStats(black,null,null,8,8).exposure,0)
  const moving=pictureStats(grey,black,grey,8,8)
  assert.equal(moving.motion,1000)
  assert.equal(moving.change,0)
})

test('Crop follows off-centre detail and defaults to the centre for an empty shot',()=>{
  const pixels=new Uint8Array(64*36).fill(30)
  assert.equal(pictureStats(pixels,null,null,64,36).focusX,.5)
  for(let y=3;y<18;y++)for(let x=42;x<60;x+=2)pixels[64*y+x]=180
  const stats=pictureStats(pixels,null,null,64,36)
  assert.ok(stats.focusX>.70&&stats.focusY<.4&&stats.detail>0)
})

test('Speech rounding protects consonants, merges touching ranges and fits the source',()=>{
  assert.deepEqual(speechFrames([
    {start:0,end:.11},{start:.13,end:.21},{start:.6,end:1.5},{start:3,end:4}
  ],30),[[0,7],[18,30]])
})

test('A silent buffer goes through Blood detection without inventing speech',async t=>{
  const samples=new Float32Array(48000)
  t.mock.method(globalThis,'fetch',async url=>new Response(await readFile(url)))
  media.set('silence',{len:30,kind:'audio',audio:{length:samples.length,numberOfChannels:1,
    sampleRate:48000,getChannelData:()=>samples}})
  t.after(()=>media.clear())
  const [result,absent]=await analyzeSources(['silence','missing'])
  assert.equal(result.warning,undefined)
  assert.deepEqual(result.speech,[])
  assert.deepEqual(result.windows,[{start:0,end:30,score:0,focusX:.5,focusY:.5}])
  assert.ok(absent.warning)
  assert.deepEqual(absent.windows,[])
})

// A deterministic offscreen decoder. Never seek the preview's video element.
function decoder(t){
  class Video extends EventTarget {
    time=0
    duration=3600
    set src(value){queueMicrotask(()=>this.dispatchEvent(new Event('loadeddata')))}
    get currentTime(){return this.time}
    set currentTime(value){
      this.time=value
      queueMicrotask(()=>this.dispatchEvent(new Event('seeked')))
    }
    removeAttribute(){}
    pause(){}
    load(){this.released=true}
  }
  const video=new Video()
  let frame=0
  const ctx={
    drawImage(v){frame=v.currentTime},
    getImageData(){
      const data=new Uint8ClampedArray(64*36*4).fill(100)
      if(frame>=1.3&&frame<1.45)data.fill(190)
      return {data}
    }
  }
  globalThis.document={createElement:tag=>tag==='video'?video:{getContext:()=>ctx}}
  media.set('video',{len:121,kind:'video',blob:new Blob(),video:{currentTime:2.52}})
  t.after(()=>{delete globalThis.document;media.clear()})
  return video
}

test('Sample windows cover the exact frame range and keep the editor playhead intact',async t=>{
  const decoderVideo=decoder(t)
  const [row]=await analyzeSources(['video'],{mode:2})
  assert.equal(row.warning,undefined)
  assert.equal(row.windows.at(-1).end,121)
  assert.equal(row.windows[0].start,0)
  assert.ok(row.windows[1].score>row.windows[0].score)
  assert.ok(row.windows[1].score>row.windows[2].score)
  for(let i=1;i<row.windows.length;i++)assert.equal(row.windows[i].start,row.windows[i-1].end)
  assert.equal(media.get('video').video.currentTime,2.52)
  assert.ok(decoderVideo.released)
  media.get('video').len=108000
  const [long]=await analyzeSources(['video'])
  assert.ok(long.windows.length<=24)
})

test('Cancellation releases an active decoder and rejects with AbortError',async t=>{
  const decoderVideo=decoder(t),controller=new AbortController()
  await assert.rejects(analyzeSources(['video'],{
    signal:controller.signal,progress:()=>controller.abort()
  }),{name:'AbortError'})
  assert.ok(decoderVideo.released)
})

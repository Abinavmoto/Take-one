import test from 'node:test'
import assert from 'node:assert/strict'
import {changeView,bindSource,draftSnapshot,fingerprint} from '../../docs/studio/interview-store.js'
import {outputJobs,sidecars,checkedReceipt,runBatch} from '../../docs/studio/interview-batch.js'
import {fillGaps} from '../../docs/studio/interview.js'
import {media} from '../../docs/studio/media.js'
import {buildShort} from '../../docs/studio/cuts.js'
import {cutRanges,split,all} from '../../docs/studio/edit.js'

const asset={id:'original',kind:'video',name:'Talk',len:216000,blob:new Blob(['fixture']),interviewDigest:'source'}
function project(){
  const p=buildShort({main:asset,first:107990,last:108040,ranges:[[107990,108040]],
    cues:[{start:107990,len:50,text:'Why this design?'}]})
  p.interview={digest:'source',id:'a'}
  return p
}

test('Splitting a long-source draft and removing a pause preserves both crops, captions and source times',()=>{
  const p=project()
  const video=all(p).find(c=>c.kind==='video')
  const caption=all(p).find(c=>c.kind==='text')
  video.x=12;caption.y=29
  changeView(p,false)
  video.x=-3;caption.y=19
  const id=split(p,video.id,20)
  assert.equal(p.interview.framing.tall[id].x,12)
  cutRanges(p,[[0,8],[14,50]])
  assert.deepEqual(p.shortSource.ranges,[[107990,107998],[108004,108010],[108010,108040]])
  assert.deepEqual(Object.keys(p.interview.framing.tall).sort(),all(p).map(c=>c.id).sort())
  for(const tall of [true,false]){
    changeView(p,tall)
    for(const c of all(p)){
      if(c.kind==='video')assert.equal(c.x,tall?12:-3)
      if(c.kind==='text')assert.equal(c.y,tall?29:19)
    }
  }
})

test('Content key reads bounded slices, catches middle edits and supports cancellation',async()=>{
  const bytes=new Uint8Array(9*1024**2)
  const read=async()=>{
    const blob=new Blob([bytes])
    return fingerprint({size:bytes.length,slice(start,end){
      assert.ok(end-start<=4*1024**2)
      return blob.slice(start,end)
    }})
  }
  const key=await read()
  bytes[5*1024**2]=1
  assert.notEqual(await read(),key)
  await assert.rejects(fingerprint(new Blob(['x']),{signal:AbortSignal.abort()}),{name:'AbortError'})
})

test('Relink by digest and preserve independent aspect framing and one shared edit',()=>{
  const p=project()
  p.previous=project()
  assert.equal(draftSnapshot(p).previous,undefined)
  assert.throws(()=>bindSource(p,{id:'wrong'}),/Relink/)
  const q=bindSource(p,{...asset,id:'new'})
  const c=q.tracks.find(t=>t.name==='Source').clips[0]
  assert.equal(c.src,'new')
  assert.equal(c.off,107990)
  assert.equal(p.shortSource.src,'original')
  c.x=.5
  changeView(q,false)
  c.x=6;c.len=30
  changeView(q,true)
  assert.equal(c.x,.5)
  assert.equal(c.len,30)
  changeView(q,false)
  assert.equal(c.x,6)
})

test('Manual subtitles take precedence over inferred fillers and overlapping speech',()=>{
  const srt=[{start:50,len:10,text:'user words'}]
  const speech=[{start:1,len:10},{start:40,len:11},{start:51,len:11},{start:60,len:12}]
  assert.deepEqual(fillGaps(srt,speech),[speech[0],srt[0],speech.at(-1)])
})

test('An output is reused only when the bytes agree, including same-size replacements',async()=>{
  const movie=new Blob(['abc'])
  const receipt={bytes:3,checksum:await fingerprint(movie),file:'a.mp4'}
  const dir=blob=>({getFileHandle:async()=>({getFile:async()=>blob})})
  assert.equal(await checkedReceipt(dir(movie),receipt),true)
  assert.equal(await checkedReceipt(dir(new Blob(['def'])),receipt),false)
  assert.equal(await checkedReceipt({getFileHandle:async()=>{throw new DOMException('Missing','NotFoundError')}},receipt),false)
})

test('Batch download fallback offers one file at a time, preserves timestamps and releases after cancellation',async()=>{
  const draft=project(),controller=new AbortController()
  media.set(asset.id,{...asset,audio:{}})
  const jobs=outputJobs([{key:'one',draft,revision:'abcdef'}],{aspect:'both'})
  assert.notEqual(jobs[0].key,jobs[1].key)
  assert.notEqual(jobs[0].key,outputJobs([{key:'one',draft,revision:'new'}])[0].key)
  assert.equal((await sidecars(jobs[0],{file:'one.mp4'})[1][1].text()).includes('00:00:01,667'),true)
  let count=0
  await assert.rejects(runBatch(jobs,asset,{signal:controller.signal,
    renderer:async()=>({frames:50,bytes:3,blob:new Blob(['abc']),audio:'AAC-LC'}),
    onDownload:async(blob,r,files)=>{
      assert.equal(files.length,2)
      assert.deepEqual(r.ranges,[[107990,108040]])
      count++;controller.abort()
    }}),{name:'AbortError'})
  assert.equal(count,1)
  media.clear()
})

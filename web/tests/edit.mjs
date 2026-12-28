// Run with Node 22.7+ using the same module the browser imports.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  FPS,active,all,clip,cutRanges,duration,end,evaluated,fit,frameText,insert,keyframe,
  lane,make,parseSRT,parseTXT,project,source,speechPlan,split,subtitles,track
} from '../../docs/studio/edit.js'

const add=(p,t,c)=>{
  assert.equal(insert(p,c,t.id),true)
  return c
}
const uniqueIds=items=>assert.equal(new Set(items.map(c=>c.id)).size,items.length)

test('blank and demo projects have independent tracks on a 30 fps clock',()=>{
  const empty=project(false), demo=project()
  assert.equal(FPS,30)
  assert.equal(duration(empty),1)
  assert.deepEqual(all(empty),[])
  assert.equal(duration(demo),360)
  assert.deepEqual(empty.tracks.map(t=>t.type),['text','picture','picture','audio','audio'])
  uniqueIds([...empty.tracks,...demo.tracks,...all(demo)])
  assert.equal(frameText(0),'00:00:00:00')
  assert.equal(frameText(1799),'00:00:59:29')
  assert.equal(frameText(1800),'00:01:00:00')
  assert.equal(frameText(108000),'01:00:00:00')
  const titles=demo.tracks[0].clips
  assert.equal(titles.filter(c=>active(c,90)).length,1)
  assert.equal(active(titles[0],end(titles[0])),false)
  assert.equal(active(titles[1],titles[1].start),true)
})

test('insertion sorts by time, permits touching clips and isolates overlap by lane',()=>{
  const p=project(false), [,overlay,picture]=p.tracks
  const last=add(p,picture,make('video','last',30,20))
  const first=add(p,picture,make('video','first',0,30))
  assert.deepEqual(picture.clips,[first,last])
  assert.equal(track(p,first.id),picture)
  assert.equal(clip(p,last.id),last)
  for(const [start,len] of [[29,2],[31,1],[0,51],[49,2]]) {
    assert.equal(insert(p,make('video','overlap',start,len),picture.id),false)
  }
  add(p,overlay,make('image','inset',29,2))
  assert.deepEqual(picture.clips,[first,last])
  assert.equal(duration(p),50)
})

test('trim and move proposals obey adjacent clips, integer frames and source limits',()=>{
  const p=project(false), picture=p.tracks[2]
  const c=add(p,picture,make('video','camera',30,40,{off:10,max:60}))
  add(p,picture,make('video','ending',80,5))
  const trimmed={...c,start:40,off:20,len:30}
  assert.equal(fit(picture,trimmed),true)
  assert.equal(end(c),end(trimmed))
  for(let f=40;f<70;f++)assert.equal(source(c,f),source(trimmed,f))
  assert.equal(fit(picture,{...c,len:50}),true)
  assert.equal(fit(picture,{...c,start:40}),true)
  assert.equal(fit(picture,{...c,start:41}),false)
  for(const patch of [
    {start:-1},{off:-1},{len:0},{len:51,start:0},{start:30.5},{off:10.5},{len:39.5}
  ])assert.equal(fit(picture,{...c,...patch}),false,JSON.stringify(patch))
  assert.equal(fit(picture,make('video','one frame',107999,1)),true)
  assert.equal(fit(picture,make('video','overrun',107999,2)),false)
})

test('splitting leaves both halves at the original source time and copies keys independently',()=>{
  const p=project(false), picture=p.tracks[2]
  const c=add(p,picture,make('model','crank',15,80,{
    off:10,src:'machine.obj',keys:[{at:0,zoom:1},{at:75,zoom:2}]
  }))
  const before=structuredClone(c)
  for(const bad of [14,15,95,96,15.5,NaN]) {
    assert.equal(split(p,c.id,bad),null)
    assert.deepEqual(picture.clips,[before])
  }
  assert.equal(split(p,'missing',40),null)
  const right=clip(p,split(p,c.id,40))
  assert.notEqual(c.id,right.id)
  assert.equal(right.src,c.src)
  assert.equal(c.len,25)
  assert.deepEqual([right.start,right.len,right.off],[40,55,35])
  for(let f=15;f<95;f++) {
    const pieces=picture.clips.filter(x=>active(x,f))
    assert.equal(pieces.length,1)
    assert.equal(source(pieces[0],f),source(before,f))
    assert.equal(evaluated(pieces[0],f).zoom,evaluated(before,f).zoom)
  }
  right.keys[0].zoom=9
  assert.deepEqual(c.keys,before.keys)
})

test('sparse source keys interpolate per property, retain endpoints and update in place',()=>{
  const c=make('model','animation',100,60,{off:15,keys:[
    {at:20,x:0},{at:25,y:10},{at:40,x:64,y:40}
  ]})
  assert.equal(evaluated(c,100).y,10)
  assert.equal(evaluated(c,110).x,10) // t=1/4, smoothstep=5/32
  assert.equal(evaluated(c,159).x,64)
  keyframe(c,120,{zoom:1.5})
  keyframe(c,120,{opacity:0.5})
  assert.deepEqual(c.keys.map(k=>k.at),[20,25,35,40])
  assert.equal(c.keys[2].zoom,1.5)
  assert.equal(c.keys[2].opacity,0.5)
  assert.equal(c.keys[2].x,54)
})

test('an off-clip slider edit retains the animated values at the trimmed boundary',()=>{
  for(const [playhead,boundary] of [[0,20],[99,39]]) {
    const c=make('video','trimmed',20,20,{off:30,keys:[{at:0,x:0},{at:90,x:60}]})
    const x=evaluated(c,boundary).x
    keyframe(c,playhead,{opacity:0.25})
    const key=c.keys.find(k=>k.at===source(c,boundary))
    assert.equal(key.opacity,0.25)
    assert.equal(key.x,x)
  }
})

test('speech ranges clip to source trims, round outwards and protect unanalysed footage',()=>{
  const p=project(false), voice=p.tracks[3]
  const c=add(p,voice,make('audio','voice',40,120,{off:30}))
  const before=structuredClone(p)
  assert.deepEqual(speechPlan(p,c,[]),[])
  assert.deepEqual(speechPlan(p,c,[{start:0,end:0.5},{start:6,end:7}]),[])
  assert.deepEqual(speechPlan(p,c,[{start:1.21,end:2.31}]),[[0,40],[42,84]])
  assert.deepEqual(speechPlan(p,{...c,len:90},[{start:0.5,end:4.9}],0),[[0,40],[40,130],[130,160]])
  assert.deepEqual(p,before)
})

test('applying speech cuts keeps captions, movement, audio, gaps and hidden tracks synchronized',()=>{
  const p=project(false), [titles,overlay,picture,voice,sound]=p.tracks
  const mic=add(p,voice,make('audio','voice',40,120,{src:'mic',off:30}))
  add(p,picture,make('model','crank',0,220,{keys:[{at:0,orbit:-15},{at:219,orbit:90}]}))
  add(p,titles,make('text','first',35,50))
  add(p,titles,make('text','second',90,50))
  add(p,overlay,make('video','webcam',50,125,{src:'camera',off:9}))
  add(p,sound,make('audio','room',10,190,{src:'room',off:10}))
  sound.muted=true
  overlay.hidden=true
  const before=structuredClone(p)
  const keep=speechPlan(p,mic,[
    {start:1.5,end:2.5},{start:2.6,end:3},{start:3.5,end:4}
  ],0)
  // The 3-frame pause merges. The 15-frame pause remains available to cut.
  assert.deepEqual(keep,[[0,40],[55,100],[115,130],[160,220]])
  cutRanges(p,keep)
  assert.equal(duration(p),160)
  uniqueIds(all(p))
  assert.equal(sound.muted,true)
  assert.equal(overlay.hidden,true)
  let out=0
  for(const [start,stop] of keep)for(let f=start;f<stop;f++,out++) {
    for(const [i,t] of p.tracks.entries()){
      const sample=(t,f)=>t.clips.filter(c=>active(c,f)).map(c=>[
        c.name,c.src,source(c,f),evaluated(c,f).orbit
      ])
      assert.deepEqual(sample(t,out),sample(before.tracks[i],f),t.name+' at '+out)
    }
  }
})

test('SRT import and export round-trip multiline Unicode, CRLF and single-frame timing',()=>{
  const p=project(false), titles=p.tracks[0]
  const text='1\r\n00:00:00,033 --> 00:00:00,067\r\n轴\r\nShaft\r\n\r\n00:00:01.000 --> 00:00:02.500\r\nΔ speed\r\n'
  const cues=parseSRT(text)
  const timing=c=>[c.name,c.start,c.len]
  assert.deepEqual(cues.map(timing),[['轴\nShaft',1,1],['Δ speed',30,45]])
  for(const cue of cues)add(p,titles,cue)
  const extra=lane('Highlights','text')
  p.tracks.push(extra)
  add(p,extra,make('text','Middle',2,28))
  const srt=subtitles(p)
  assert.ok(srt.includes('2\n00:00:00,067 --> 00:00:01,000\nMiddle'))
  assert.deepEqual(parseSRT(srt).map(timing),[timing(cues[0]),['Middle',2,28],timing(cues[1])])
  extra.hidden=true
  assert.deepEqual(parseSRT(subtitles(p)).map(timing),cues.map(timing))
})

test('SRT validation rejects invalid cues, overlaps and times beyond the one-hour edit',()=>{
  const first='00:00:00,000 --> 00:00:01,500\nFirst'
  for(const malformed of [
    '', 'No timing', '00:00:01,000 --> 00:00:01,000\nZero',
    '00:00:03,000 --> 00:00:02,000\nBackwards',
    '00:00:65,000 --> 00:01:07,000\nInvalid seconds',
    '00:59:59,000 --> 01:00:01,000\nOutside timeline',
    first+'\n\n00:00:01,000 --> 00:00:02,000\nOverlap'
  ])assert.throws(()=>parseSRT(malformed),Error,malformed)
  assert.equal(end(parseSRT('00:59:59,967 --> 01:00:00,000\nEnd')[0]),108000)
})

test('TXT captions accept timed millisecond sheets and plain script lines',()=>{
  const timed=parseTXT('0 2000 Watch the *crank* rotate\n2000 4000 The *rod* pushes\n')
  assert.deepEqual(timed.map(c=>[c.name,c.start,c.len,c.highlight]),[
    ['Watch the crank rotate',0,60,'crank'],
    ['The rod pushes',60,60,'rod']
  ])
  const plain=parseTXT('First card\nSecond card\n',{remaining:120})
  assert.deepEqual(plain.map(c=>[c.name,c.start,c.len]),[['First card',0,60],['Second card',60,60]])
  const empty=parseTXT('Only line')
  assert.deepEqual(empty.map(c=>[c.name,c.start,c.len]),[['Only line',0,60]])
  assert.throws(()=>parseTXT(''),Error)
  assert.throws(()=>parseTXT('0 1000 Timed\nPlain line'),Error)
  assert.throws(()=>parseTXT('2000 1000 Backwards'),Error)
})

test('SRT flattens simultaneous visible caption layers without overlapping cues',()=>{
  const p=project(false),extra=lane('Subtitles','text')
  p.tracks.push(extra)
  add(p,p.tracks[0],make('text','Original',0,60))
  add(p,extra,make('text','Translated',30,60))
  assert.deepEqual(parseSRT(subtitles(p)).map(c=>[c.start,c.len,c.name]),[
    [0,30,'Original'],[30,30,'Original\nTranslated'],[60,30,'Translated']
  ])
})

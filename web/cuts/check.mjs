import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {rankShorts,approvedRanges,mappedClip,buildShort,thoughtStart} from '../../docs/studio/cuts.js'
import {captionYForInset} from '../../docs/studio/inset.js'
import {active,all,source,duration,end,subtitles,parseSRT} from '../../docs/studio/edit.js'
import {focusAt} from '../../docs/studio/focus.js'

const bytes=await readFile(new URL('../../docs/studio/blood-cuts.wasm',import.meta.url))
const main={id:'main',name:'Screen.webm',kind:'video',len:500}
const cam={id:'cam',name:'Camera.webm',kind:'video',len:195}
const mic={id:'mic',name:'Microphone.wav',kind:'audio',len:260}
const cue=(start,len,text)=>({start,len,text})
const clips=(p,name)=>p.tracks.find(t=>t.name===name).clips
const times=cs=>cs.map(c=>[c.start,c.off,c.len])
const point=(at,x,y,confidence=1)=>({at,x,y,confidence})
const tracking={path:[point(60,.1,.2),point(120,.5,.6),point(150,.8,.8,0),
  point(180,.9,.6),point(210,.2,.4),point(240,.5,.7)],cuts:[210]}
const keep=(first,last,removals=[])=>approvedRanges(first,last,removals,bytes)
const remove=(start,end)=>({start,end})

test('Blood scores contiguous excerpts and retains spoken order inside each pick',async()=>{
  const cues=['We go.','Out soon.','Try risk.','Build hard.','We run.','Learn now.']
    .map((text,i)=>cue(i*30,30,text))
  const saved=structuredClone(cues)
  const ranked=await rankShorts(cues,60,{bytes})
  assert.deepEqual(ranked.map(p=>[p.start,p.end]),[[60,120],[120,180],[0,60]])
  assert.equal(ranked[0].text,'Try risk. Build hard.')
  for(const [i,r] of ranked.entries()){
    assert.ok(cues.some(c=>c.start===r.start)&&cues.some(c=>end(c)===r.end))
    assert.ok(!i||ranked[i-1].score>=r.score)
    assert.ok(!ranked.slice(0,i).some(a=>a.start<r.end&&r.start<a.end))
  }
  assert.deepEqual(cues,saved)
  assert.equal((await rankShorts(cues,60,{bytes,keywords:'OUT soon'}))[0].start,0)
  const tamil=[cue(0,30,'We go.'),cue(60,30,'முயற்சி வெற்றி.')]
  assert.equal((await rankShorts(tamil,30,{bytes}))[0].start,60)
  const many=Array.from({length:12},(_,i)=>cue(i*60,30,'Go.'))
  assert.deepEqual((await rankShorts(many,30,{bytes})).map(p=>p.start),[0,60,120,180,240])
})

test('Highlight suggestions snap off mid-sentence caption fragments',async()=>{
  const cues=[
    cue(0,40,'Design rules matter.'),
    cue(50,40,'They will'),
    cue(100,50,'probably lead to better parts and these'),
    cue(160,40,'rules help over time.'),
    cue(220,40,'What can a designer change?'),
    cue(270,50,'Make the holes bigger and the printer'),
    cue(330,40,'can manufacture the part.'),
    cue(400,80,'Keep the excerpt near thirty seconds of speech.')
  ]
  const ranked=await rankShorts(cues,90,{bytes,theme:'engineering',keywords:'design rules holes'})
  assert.ok(ranked.length)
  for(const pick of ranked){
    const start=cues.find(c=>c.start===pick.start)
    assert.ok(start,'Pick starts on a cue '+pick.start)
    assert.doesNotMatch(pick.text,/^probably /)
    assert.doesNotMatch(start.text,/^probably /)
    assert.ok(thoughtStart(cues,cues.indexOf(start)))
  }
})

test('Talk SRT highlights start on a thought or cue boundary',async()=>{
  const text=await readFile(new URL('../../tests/web/fixtures/design-for-3d-printing.srt',import.meta.url),'utf8')
  const cues=parseSRT(text,864000).map(c=>({start:c.start,len:c.len,text:c.name}))
  const picks=await rankShorts(cues,30*30,{bytes,theme:'engineering',
    keywords:'3d printing, share designs, mechanical parts, manufacturing'})
  assert.equal(picks.length,5)
  const banned=['probably lead','see come on','as i mentioned']
  for(const pick of picks){
    const i=cues.findIndex(c=>c.start===pick.start)
    assert.ok(i>=0,'Start is a cue boundary '+pick.start)
    assert.ok(thoughtStart(cues,i),'Suggestion starts mid-thought: '+pick.text)
    assert.ok(cues.some(c=>end(c)===pick.end),'End is a cue boundary '+pick.end)
    for(const bad of banned)assert.equal(pick.text.toLowerCase().startsWith(bad),false,pick.text)
  }
})

test('Ranking accepts adjacent cues and rejects overlapping or invalid cue times',async()=>{
  assert.deepEqual(await rankShorts([],60,{bytes}),[])
  const a=cue(8,12,'Try.'),b=cue(20,10,'Again.')
  const ranked=await rankShorts([a,b],22,{bytes})
  assert.deepEqual([ranked[0].start,ranked[0].end],[8,30])
  await assert.rejects(rankShorts([b,a],60,{bytes}))
  await assert.rejects(rankShorts([a,{...b,start:19}],60,{bytes}))
  await assert.rejects(rankShorts([a],14,{bytes}))
  for(const bad of [cue(-1,4,'x'),cue(0,0,'x'),cue(0,2.5,'x'),cue(863999,2,'x')])
    await assert.rejects(rankShorts([bad],60,{bytes}))
})

test('Unsorted, overlapping, nested and touching removals form a half-open union',async()=>{
  const cuts=[remove(60,80),remove(110,180),remove(3,25),remove(76,87),remove(61,70),
    remove(87,96),remove(25,26),remove(180,232),remove(60,80)]
  const saved=structuredClone(cuts)
  assert.deepEqual(await keep(20,130,cuts),[[26,60],[96,110]])
  assert.deepEqual(cuts,saved)
  assert.deepEqual(await keep(10,20,[remove(0,10),remove(20,25)]),[[10,20]])
  assert.deepEqual(await keep(0,1),[[0,1]])
  await assert.rejects(keep(10,20,[remove(10,13),remove(12,21)]),/no footage/)
  await assert.rejects(keep(0,108001))
  await assert.rejects(keep(0,30,[remove(2,2)]))
  await assert.rejects(keep(0,30,[remove(-1,4)]))
})

test('Cut complement agrees with a per-frame oracle on varied edit lists',async()=>{
  let random=715
  function draw(n){
    random=(Math.imul(random,1664525)+1013904223)>>>0
    return random%n
  }
  for(let trial=0;trial<32;trial++){
    const first=draw(30),last=first+1+draw(150)
    const removals=Array.from({length:draw(20)},()=>{
      const start=draw(180)
      return remove(start,start+1+draw(25))
    })
    const frames=Array.from({length:last-first},(_,i)=>first+i)
      .filter(f=>!removals.some(r=>r.start<=f&&f<r.end))
    if(!frames.length){await assert.rejects(keep(first,last,removals));continue}
    const ranges=await keep(first,last,removals)
    assert.deepEqual(ranges.flatMap(([a,b])=>Array.from({length:b-a},(_,i)=>i+a)),frames)
    assert.ok(ranges.every(([a,b],i)=>a<b&&(!i||ranges[i-1][1]<a)))
  }
})

test('Positive camera delay and negative mic offset crop at the source boundaries',()=>{
  assert.deepEqual(times([mappedClip(cam,60,300,90)]),[[30,0,195]])
  assert.deepEqual(times([mappedClip(mic,60,300,-15)]),[[0,75,185]])
  assert.throws(()=>mappedClip(cam,0,60,60),/overlap/)
  assert.throws(()=>mappedClip(cam,0,60,-cam.len),/overlap/)
})

test('All retained screen, camera, microphone and tracker frames map to the same original instant',async()=>{
  const ranges=await keep(60,300,[remove(110,145),remove(135,155),remove(240,250)])
  const p=buildShort({main,cam,mic,camOffset:90,micOffset:-15,first:60,last:300,ranges,
    tracking,screen:true,corner:'left',format:'tall'})
  assert.deepEqual(times(clips(p,'Screen')),[[0,60,50],[50,155,85],[135,250,50]])
  assert.deepEqual(times(clips(p,'Webcam')),[[30,0,20],[50,65,85],[135,160,35]])
  assert.deepEqual(times(clips(p,'Microphone')),[[0,75,50],[50,170,85]])
  assert.ok(clips(p,'Webcam').every(c=>c.inset==='left'&&c.volume===0))
  assert.ok(clips(p,'Screen').every(c=>c.volume===0&&c.tracking.zoom===1.12))
  assert.equal(p.tall,true)
  assert.equal(duration(p),185)
  assert.equal(all(p).length,new Set(all(p).map(c=>c.id)).size)
  let output=0
  for(const [a,b] of ranges)for(let f=a;f<b;f++,output++){
    for(const [name,asset,offset] of [['Screen',main,0],['Webcam',cam,90],['Microphone',mic,-15]]){
      const live=clips(p,name).filter(c=>active(c,output))
      assert.equal(live.length,+(f>=offset&&f<offset+asset.len))
      if(!live.length)continue
      const c=live[0]
      assert.equal(c.src,asset.id)
      assert.equal(source(c,output),f-offset)
      if(c.tracking)assert.deepEqual(focusAt(c.tracking,source(c,output)),focusAt(tracking,f))
    }
  }
  assert.equal(output,duration(p))
})

test('SRT includes trimmed captions only and rejoins phrases across deleted pauses',async()=>{
  const ranges=await keep(30,210,[remove(90,120)])
  const cues=[cue(0,30,'Before.'),cue(30,30,'Build.'),cue(60,90,'Learn again.'),
    cue(150,80,'Change.'),cue(230,4,'After.')]
  const p=buildShort({main,first:30,last:210,ranges,cues,brand:'Signature text',headline:'Headline text',
    broll:{asset:cam,window:{start:8,end:91,focusX:.2,focusY:.3}}})
  for(const name of ['Transitions','Headline','Signature','B-roll'])assert.ok(clips(p,name).length)
  assert.deepEqual(times(clips(p,'Captions')),[[0,0,30],[30,0,60],[90,0,60]])
  assert.ok(clips(p,'Captions').every(c=>c.motion.span===c.len))
  assert.equal(clips(p,'Captions')[0].highlight,'build')
  assert.equal(clips(p,'Source')[0].volume,1)
  assert.deepEqual(parseSRT(subtitles(p)).map(c=>[c.name,c.start,end(c)]),
    [['Build.',0,30],['Learn again.',30,90],['Change.',90,150]])
  const clean=buildShort({main,first:45,last:160,ranges:[[45,160]],cues,look:'clean'})
  assert.ok(clips(clean,'Captions').every(c=>!c.motion))
  assert.deepEqual(parseSRT(subtitles(clean)).map(c=>[c.name,c.start,end(c)]),
    [['Build.',0,15],['Learn again.',15,105],['Change.',105,115]])
  assert.equal(clips(p,'Headline')[0].motion.hold,true)
  const inset=buildShort({main,cam,first:0,last:90,ranges:[[0,90]],cues,format:'wide',screen:true,look:'clean'})
  assert.equal(clips(inset,'Captions')[0].y,captionYForInset(960,540,{side:'right',lines:2}))
  assert.ok(clips(inset,'Captions')[0].y<15)
  const tall=buildShort({main,cam,first:0,last:90,ranges:[[0,90]],cues,format:'tall',screen:true,look:'clean'})
  assert.equal(clips(tall,'Captions')[0].y,captionYForInset(540,960,{side:'right',lines:2}))
})

test('Removing repeated fillers refers to occurrences in the original phrase',async()=>{
  const removed=[{text:'um',start:0,end:5,occurrence:0},{text:'um',start:25,end:30,occurrence:1}]
  const ranges=await keep(0,60,removed)
  const p=buildShort({main,first:0,last:60,ranges,cues:[cue(0,60,'Um try um again')],removed})
  assert.deepEqual(parseSRT(subtitles(p)).map(c=>[c.name,c.start,c.len]),[['try again',0,50]])
})

test('Source focus interpolation stops at cuts, lost observations and clip limits',()=>{
  assert.equal(focusAt(null,60),null)
  assert.equal(focusAt({path:[]},60),null)
  assert.equal(focusAt(tracking,59),null)
  assert.equal(focusAt(tracking,241),null)
  const between=focusAt(tracking,90)
  assert.ok(Math.abs(between.x-.3)<1e-12&&Math.abs(between.y-.4)<1e-12)
  assert.equal(focusAt(tracking,149).x,.5)
  assert.equal(focusAt(tracking,150),null)
  assert.equal(focusAt(tracking,179),null)
  assert.equal(focusAt(tracking,180).x,.9)
  assert.equal(focusAt(tracking,209).x,.9)
  assert.equal(focusAt(tracking,210).x,.2)
  assert.equal(focusAt(tracking,240).x,.5)
  assert.equal(focusAt({path:[point(0,.2,.3,.19)]},0),null)
  assert.equal(focusAt({path:[point(0,.2,.3,.2)]},0).x,.2)
})

test('A selected mic or camera must overlap at least one retained interval',async()=>{
  const ranges=await keep(0,180,[remove(0,30),remove(90,120)])
  const edit={main,first:0,last:180,ranges}
  assert.throws(()=>buildShort({...edit,mic:{...mic,len:30}}))
  assert.throws(()=>buildShort({...edit,cam:{...cam,len:30},camOffset:90}))
  const p=buildShort({...edit,mic:{...mic,len:31},cam:{...cam,len:31},camOffset:90})
  assert.deepEqual(times(clips(p,'Microphone')),[[0,30,1]])
  assert.deepEqual(times(clips(p,'Webcam')),[[60,30,1]])
})

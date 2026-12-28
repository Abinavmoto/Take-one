import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {rankInterview,searchInterview,mergeWindows} from '../../docs/studio/interview-rank.js'
import {buildShort,rankShorts,scoreShorts} from '../../docs/studio/cuts.js'
import {duration,end,source} from '../../docs/studio/edit.js'

const bytes=await readFile(new URL('../../docs/studio/blood-cuts.wasm',import.meta.url))
const cue=(start,len,text)=>({start,len,text})
const word=(start,end,text,score=.9)=>({start,end,text,score})
const lines=(text,width=90,at=0)=>text.map((s,i)=>cue(at+i*width,width,s))
const rank=(cues,goal,overrides={})=>rankInterview(cues,goal,{bytes,theme:'engineering',...overrides})

test('Padded hypotheses keep two repeated words, not four, even when times straddle the seam',()=>{
  const a=word(3581,3590,'no'),b=word(3591,3603,'no'),c=word(3605,3618,'failure')
  const windows=[
    {start:3600,end:7200,words:[word(3582,3591,'No'),word(3596,3606,'no'),c]},
    {start:0,end:3600,words:[a,b,word(3606,3618,'failure',.5)]}
  ]
  const snapshot=structuredClone(windows)
  const merged=mergeWindows(windows)
  assert.deepEqual(merged.words.map(w=>w.text),['no','no','failure'])
  assert.deepEqual(merged.flags,[])
  assert.equal(merged.words[2].score,.9)
  assert.deepEqual(mergeWindows([...windows].reverse()),merged)
  assert.deepEqual(windows,snapshot)
  assert.equal(searchInterview(merged.cues,'no no FAILURE').length,1)
})

test('Conflicting recognition near a seam selects one reading, flags its caption and preserves the final partial core',()=>{
  const merged=mergeWindows([
    {start:0,end:3600,words:[word(3594,3606,'fifteen',.58),word(3607,3618,'kg')]},
    {start:3600,end:3620,words:[word(3594,3606,'fifty',.96),word(3607,3618,'kg')]}
  ])
  assert.deepEqual(merged.flags,[3600])
  assert.deepEqual(merged.words.map(w=>w.text),['fifty','kg'])
  const [result]=searchInterview(merged.cues,'fifty kg')
  assert.ok(result.flags.some(f=>f.includes('join')))
  assert.equal(result.end,3618)
})

test('Silence is allowed. Missing core prevents a ranking or phrase from spanning a gap even with adjacent captions',async()=>{
  assert.deepEqual(mergeWindows([{start:0,end:30,words:[]}]),{words:[],cues:[],flags:[]})
  const {cues}=mergeWindows([
    {start:0,end:90,words:[word(0,90,'engine'),word(90,100,'padded')]},
    {start:120,end:210,words:[word(110,120,'padding'),word(120,210,'cost')]}
  ])
  assert.deepEqual(cues.map(c=>c.text),['engine','cost'])
  assert.equal(searchInterview(cues,'engine cost').length,0)
  const ranked=await rank(cues,210)
  assert.equal(ranked.length,2)
  assert.ok(ranked.every(r=>r.end<=90||r.start>=120))
  assert.ok(ranked.every(r=>!r.before&&!r.after))
  assert.throws(()=>mergeWindows([{start:0,end:90,words:[]},{start:89,end:120,words:[]}]))
})

test('Cross-hour question, answer and limiting clause produce one independent 45-second timeline',async()=>{
  const cues=lines(['How did the engine change?', 'It became faster.', 'But not with a full load.'],450,107640)
  const [r]=await rank(cues,900)
  assert.deepEqual([r.start,r.end],[107640,108990])
  assert.match(r.text,/^How .*But not with a full load\.$/)
  assert.match(r.reason,/question/)
  const p=buildShort({main:{name:'Talk',id:'talk',kind:'video',len:216000},first:r.start,last:r.end,
    ranges:[[r.start,r.end]],cues})
  assert.equal(duration(p),1350)
  const src=p.tracks.find(t=>t.name==='Source').clips[0]
  assert.equal(source(src,0),107640)
  assert.equal(source(src,1349),108989)
  assert.deepEqual(p.tracks[0].clips.map(c=>[c.start,end(c)]),[[0,450],[450,900],[900,1350]])
})

test('Keep split units and exceptions attached. Leave adjacent context available for review',async()=>{
  const cues=lines(['The meeting ended.', 'The motor used 27', 'kilowatts', 'unless the battery was low.', 'Then we left.'])
  const [r]=await rank(cues,180,{keywords:'motor'})
  assert.equal(r.text,'The motor used 27 kilowatts unless the battery was low.')
  assert.equal(r.before,'The meeting ended.')
  assert.equal(r.after,'Then we left.')
  assert.deepEqual(await rank(cues,180,{keywords:'transistor'}),[])
  assert.deepEqual(await rank(lines(['Why change the motor?']),90),[])
})

test('Exact normalized phrases cross cue boundaries, track corrected words and never cross long silence',()=>{
  const cues=lines(['From FIRST,','principles to','a café.','முயற்சி வெற்றி.'])
  assert.equal(searchInterview(cues,'first principles')[0].end,180)
  assert.equal(searchInterview(cues,'First principle').length,0)
  assert.equal(searchInterview(cues,'CAFE\u0301')[0].start,180)
  assert.equal(searchInterview(cues,'முயற்சி வெற்றி')[0].start,270)
  cues[1].text='parts to'
  assert.equal(searchInterview(cues,'first principles').length,0)
  assert.equal(searchInterview(cues,'first parts').length,1)
  cues[1].start=500
  assert.equal(searchInterview(cues,'first parts').length,0)
  assert.deepEqual(searchInterview(cues,'?!'),[])
})

test('Rank both themes. Suppress duplicate quotes at different source times and flag uncertainty',async()=>{
  const cues=[cue(0,450,'We tried again after failure and learned.'),cue(600,450,'We tried again after failure and learned.'),
    {...cue(1200,450,'The problem was engine cost. This design reduced the weight.'),uncertain:true},
    cue(1800,450,'முயற்சி வெற்றி.')]
  const motivational=await rank(cues,450,{theme:'motivation'})
  assert.equal(motivational.filter(p=>p.text.startsWith('We tried')).length,1)
  assert.ok(motivational.some(r=>r.start===1800))
  const [r]=await rank(cues,450)
  assert.equal(r.start,1200)
  assert.ok(r.flags.some(s=>s.includes('uncertain')))
  assert.ok(r.score>0&&r.score<=100)
})

test('Uncapped Blood starts provide additional picks, while Make shorts still caps at five',async()=>{
  const topics=['power','cost','efficiency','speed','capacity','output','pressure','time','volume','mass']
  const cues=topics.map((topic,i)=>cue(i*450,450,'Reduce the '+topic+'.'))
  assert.equal((await scoreShorts(cues,450,{bytes})).length,10)
  assert.equal((await rankShorts(cues,450,{bytes})).length,5)
  assert.equal((await rank(cues,450)).length,10)
  assert.equal((await rank(cues,450,{limit:3})).length,3)
  await assert.rejects(rank([cues[0],cues[0]],450))
})

test('Over 16,000 cues retain the question immediately before a scoring page boundary',async()=>{
  const cues=Array.from({length:16001},(_,i)=>cue(i*30,30,'That ends here.'))
  cues[14999].text='How did you solve it?'
  cues[15000].text='We changed the motor.'
  cues[15001].text='But this involved a cost.'
  const [r]=await rank(cues,90,{keywords:'motor'})
  assert.deepEqual([r.start,r.end],[14999*30,15002*30])
  assert.equal(searchInterview(cues,'motor but').length,1)
})

test('Rescue a missing negation in the overlap and surface the disagreement',()=>{
  const a=word(3580,3594,'did'),b=word(3600,3608,'not'),c=word(3616,3628,'work')
  const {cues,flags}=mergeWindows([
    {start:0,end:3600,words:[a,b,c]},{start:3600,end:7200,words:[a,c]}
  ])
  assert.deepEqual(flags,[3600])
  assert.equal(searchInterview(cues,'did not work').length,1)
})

test('A supplied cue and adjacent speech-filled gap are searchable together',()=>{
  const cues=[cue(0,30,'machine'),{...cue(30,60,'cost'),section:0}]
  assert.equal(searchInterview(cues,'machine cost').length,1)
})

// Optional local timing harness. This exercises transcript processing only,
// with no decoding, model load or network. Each core is exactly two minutes.
if(process.env.INTERVIEW_BENCH)test('Two-hour deterministic transcript benchmark',async t=>{
  const sentences=[
    'The design problem was cost we reduced it by testing.',
    'We learned from failure and had the courage to change.',
    'The engine efficiency improved when we tested the new hardware.',
    'Never stop trying even if the goal seems impossible today.'
  ].map(s=>s.split(' '))
  const timed=Array.from({length:18000},(_,i)=>word(i*12,i*12+10,sentences[Math.floor(i/10)%4][i%10]))
  timed[8999].text='first'
  timed[9000].text='principles'
  const windows=Array.from({length:60},(_,i)=>({start:i*3600,end:(i+1)*3600,
    words:timed.slice(Math.max(i*300-7,0),(i+1)*300+7)}))
  const start=performance.now(),{words,cues,flags}=mergeWindows(windows)
  const mergeMs=performance.now()-start
  assert.equal(words.length,18000)
  assert.deepEqual(flags,[])
  const cold=performance.now(),[hit]=searchInterview(cues,'first principles')
  const indexAndSearchMs=performance.now()-cold
  assert.ok(hit.start<108000&&hit.end>108000)
  const search=[],rerank=[]
  for(let i=0;i<30;i++){
    const a=performance.now()
    searchInterview(cues,['design problem','never stop','first principles','battery'][i%4])
    const b=performance.now()
    search.push(b-a)
    const results=await rank(cues,[450,900,1350,1800,2700][i%5],{theme:i%2?'motivation':'engineering'})
    rerank.push(performance.now()-b)
    assert.ok(results.length)
  }
  const stats=times=>{
    times.sort((a,b)=>a-b)
    return {median:(times[14]+times[15])/2,p95:times[28],worst:times[29]}
  }
  t.diagnostic(JSON.stringify({node:process.version,frames:216000,words:words.length,cues:cues.length,
    mergeMs,indexAndSearchMs,searchMs:stats(search),rankMs:stats(rerank)}))
})

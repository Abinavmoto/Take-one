import assert from 'node:assert/strict'
import test from 'node:test'
import {
  all,clip,copyToOtherView,cutRanges,duration,evaluated,groupMembers,keyframe,make,project,source,split
} from '../../docs/studio/edit.js'
import {bindSource,changeView} from '../../docs/studio/interview-store.js'
import {deleteSelection,duplicateSelection,planGroupMove} from '../../docs/studio/groups.js'

function fixture(){
  const p=project(false)
  const camera=make('video','Camera',10,60,{group:'link',src:'source',max:216000,off:179000,inset:'left',fit:'cover'})
  const caption=(start,len)=>make('text','Words',start,len,{group:'link',size:56,y:30})
  p.tracks[0].clips=[caption(10,15),caption(28,20),caption(50,17)]
  p.tracks[2].clips=[camera]
  p.tracks[3].clips=[make('audio','Mic',12,58,{group:'link',off:21})]
  return {p,camera}
}

test('Every layout retains its own animation and fit across split, JSON reload and ripple edits',()=>{
  for(const interview of [false,true]){
    const {p,camera}=fixture()
    if(interview){
      p.interview={digest:'sha',id:'draft'}
      p.shortSource={src:'source'}
    }
    const words=p.tracks[0].clips[1]
    keyframe(camera,10,{x:-15,scale:1.1})
    keyframe(camera,69,{x:15})
    changeView(p,true)
    keyframe(camera,10,{x:8,scale:2})
    Object.assign(camera,{fit:'contain',inset:'',volume:.3,brightness:1.5})
    Object.assign(words,{name:'Revised',size:40,y:10})
    const id=split(p,camera.id,38)
    const right=clip(p,id)
    assert.equal(right.off,179028)
    assert.notEqual(right.group,camera.group)
    assert.equal(groupMembers(p,right).length,4)
    assert.equal(groupMembers(p,camera).length,4)
    changeView(p,false)
    assert.deepEqual([right.fit,right.inset,right.keys[0].x,right.keys[0].scale],['cover','left',-15,1.1])
    assert.deepEqual([words.name,words.size,words.y],['Revised',56,30])
    assert.deepEqual([camera.volume,camera.brightness],[.3,1.5])
    keyframe(right,38,{x:20})
    assert.equal(camera.keys.length,2)
    cutRanges(p,[[0,34],[38,70]])
    const saved=JSON.parse(JSON.stringify(p))
    const q=interview?bindSource(saved,{id:'bound',interviewDigest:'sha',len:216000}):saved
    const [a,b]=q.tracks[2].clips
    assert.equal(source(b,34),179028)
    assert.equal(evaluated(b,34).x,20)
    changeView(q,true)
    assert.equal(a.keys[0].x,8)
    assert.equal(b.keys.length,2)
    assert.notEqual(a.keys,b.keys)
    assert.equal(b.fit,'contain')
    assert.equal(b.inset,'')
    assert.deepEqual(q.tracks[0].clips.filter(c=>c.name==='Revised').map(c=>[c.y,c.size]),[[10,40],[10,40]])
    if(interview)assert.deepEqual(q.shortSource.ranges,[[179000,179024],[179028,179060]])
  }
})

test('Original interview crops upgrade without discarding existing keys. Explicit copy affects one clip.',()=>{
  const {p,camera}=fixture()
  const words=p.tracks[0].clips[0]
  keyframe(camera,10,{scale:2})
  p.interview={framing:{tall:{[camera.id]:{x:3,y:7,scale:1}}}}
  changeView(p,true)
  assert.equal(camera.y,7)
  assert.equal(camera.keys.length,1)
  words.y=10
  camera.fit='contain'
  copyToOtherView(p,camera)
  camera.keys[0].scale=3
  changeView(p,false)
  assert.equal(words.y,30)
  assert.equal(camera.fit,'contain')
  assert.equal(camera.keys[0].scale,2)
  changeView(p,true)
  assert.equal(camera.keys[0].scale,3)
})

test('Move and duplicate validate all lanes atomically and preserve offsets within a group',()=>{
  const {p,camera}=fixture()
  const voice=p.tracks[3]
  voice.hidden=true
  voice.clips.push(make('audio','Obstacle',76,8))
  const before=structuredClone(p)
  assert.equal(planGroupMove(p,camera.id,10),null)
  assert.equal(planGroupMove(p,camera.id,108000),null)
  assert.equal(duplicateSelection(p,camera.id),null)
  assert.deepEqual(p,before)
  planGroupMove(p,voice.clips[0].id,-15).apply()
  assert.deepEqual([camera.start,voice.clips[0].start,voice.clips[0].off],[0,2,21])
  voice.clips.pop()
  changeView(p,true)
  camera.inset='right'
  const id=duplicateSelection(p,camera.id)()
  const copy=clip(p,id)
  assert.equal(copy.start,60)
  assert.notEqual(copy.group,camera.group)
  assert.equal(groupMembers(p,copy).length,5)
  deleteSelection(p,camera.id)
  assert.equal(all(p).length,5)
  assert.equal(copy.inset,'right')
  changeView(p,false)
  assert.equal(copy.inset,'left')
  assert.equal(copy.off,camera.off)
})

test('Ripple delete removes the group span from every track, including crossing clips and gaps',()=>{
  const {p,camera}=fixture()
  p.tracks[1].clips=[make('image','Still',0,90,{off:9})]
  p.tracks[1].hidden=true
  const id=split(p,camera.id,38)
  deleteSelection(p,id,true)
  assert.equal(duration(p),58)
  assert.deepEqual(p.tracks[1].clips.map(c=>[c.start,c.off,c.len]),[[0,9,38],[38,79,20]])
  assert.deepEqual(p.tracks[0].clips.map(c=>[c.start,c.len]),[[10,15],[28,10]])
  assert.equal(camera.len,28)
  assert.equal(groupMembers(p,camera).length,4)
})

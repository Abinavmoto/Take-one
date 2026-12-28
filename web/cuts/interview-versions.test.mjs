import test from 'node:test'
import assert from 'node:assert/strict'
import {draftSnapshot,bindSource} from '../../docs/studio/interview-store.js'

const source={id:'relinked',len:1800,interviewDigest:'content'}
const project={
  previous:{name:'Earlier project'},studio:{id:'project',revision:17},
  name:'An edit',interview:{id:'draft',digest:'content',length:1800},
  shortSource:{src:'input'},tracks:[{clips:[
    {src:'input',off:0,len:1800},{src:'overlay',off:0,len:150}
  ]}]
}

test('Snapshots omit app history and keep timeline edits independent',()=>{
  const a=draftSnapshot(project),b=draftSnapshot(project)
  assert.equal(a.studio,undefined)
  assert.equal(a.previous,undefined)
  b.tracks[0].clips[0].len=30
  assert.equal(a.tracks[0].clips[0].len,1800)
  assert.equal(project.tracks[0].clips[0].len,1800)
  const next=bindSource(a,source)
  assert.deepEqual(next.tracks[0].clips.map(c=>c.src),['relinked','overlay'])
  assert.equal(a.shortSource.src,'input')
})

test('Draft binding requires the matching source, duration and valid source offsets',()=>{
  for(const bad of [null,{...source,interviewDigest:'unrelated'},{...source,len:2000}])
    assert.throws(()=>bindSource(project,bad),/Relink/)
  for(const invalid of [{off:1},{off:-1},{off:0.2},{len:0},{len:NaN}]){
    const next=draftSnapshot(project)
    Object.assign(next.tracks[0].clips[0],invalid)
    assert.throws(()=>bindSource(next,source),/outside/)
  }
})

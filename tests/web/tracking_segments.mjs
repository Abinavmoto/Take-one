import test from 'node:test'
import assert from 'node:assert/strict'
import {shotChange,trackingSegments} from '../../docs/studio/tracking.js'

const w=192,h=108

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

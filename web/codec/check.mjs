// Exercise the public browser binding unmodified using Node 22+.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { createBloodAVC } from '../../docs/studio/blood-avc.js';

const bytes = readFileSync(new URL('../../docs/studio/blood-avc.wasm', import.meta.url));
const module = await WebAssembly.compile(bytes);
assert.deepEqual(WebAssembly.Module.imports(module), []);
const e = await createBloodAVC(module);
const memory = () => new Uint8Array(e.memory.buffer);
const extract = (ptr,n) => Buffer.from(memory().subarray(ptr,ptr+n));
const annex = Buffer.from([0,0,0,1]);
const dump = new URL('target/', import.meta.url);
if (process.env.DUMP) mkdirSync(dump, {recursive:true});
// Reference streams independently decoded and checked against the original
// RGBA frames after integer BT.709 conversion and chroma downsampling.
const expected = {
  tiny:'891bd8b8b98578eb97535442f8d8d449cfdfc47e7777f7527231077b2fbc410f',
  edge:'cba52ca8d4f7494b6d44a02f9b60af7457d68da4c7ae5f64cfb827815cfb1ebe',
  tall:'0d63fc56439c4df2d7e0ba51c03d5f559d5a43e8aeff42348dd8ed2807b2c466',
  wide:'fc6a1e9a28979fe2946b8a974b1f9af6a116877a9258b30b9a6681bb5403582a'
};
assert.equal(e.avc_init(1921,1080,25),0);
assert.equal(e.avc_init(640,359,25),0);
assert.equal(e.avc_init(640,360,0),0);
assert.equal(e.avc_init(1920,1920,30),0);
assert.equal(e.avc_init(1920,1080,31),0);

function start(w,h,fps) {
  const p=e.avc_init(w,h,fps);
  assert.ok(p);
  return p;
}
function getHeaders() {
  const config=extract(e.avc_config(),e.avc_config_size());
  assert.deepEqual([...config.subarray(0,6)],[1,66,192,e.avc_level(),255,225]);
  const end=8+config.readUInt16BE(6);
  const sps=config.subarray(8,end),pps=config.subarray(end+3);
  assert.equal(pps.length,config.readUInt16BE(end+1));
  assert.equal(sps[0],0x67); assert.equal(pps[0],0x68);
  assert.equal(sps[3],config[3]);
  return Buffer.concat([annex,sps,annex,pps]);
}
function frame(input,data,idr,forceKey=false) {
  memory().set(data,input);
  const n=e.avc_encode(forceKey);
  const avc=extract(e.avc_output(),n);
  assert.equal(avc.readUInt32BE(0),n-4);
  assert.equal(e.avc_key(),Number(idr));
  assert.equal(avc[4]&31,idr?5:1);
  return avc.subarray(4);
}
function exercise(w,h,fps,name) {
  const p=start(w,h,fps);
  const rgba=Buffer.alloc(w*h*4), parts=[], raw=[];
  const put=(changed,key,force=false)=>{
    const a=frame(p,rgba,key,force);
    if (!changed) assert.ok(a.length<12);
    parts.push(annex,a);
    if(process.env.DUMP)raw.push(Buffer.from(rgba));
  };
  put(true,true);
  put(false,false);
  for(let y=0;y<h;y++)
    for(let x=0;x<w;x++) {
      const k=(y*w+x)*4;
      const base=(x<32&&y<32) || (x>64&&y<64);
      rgba[k]=base?205:(x*11+23*y)&255;
      rgba[k+1]=base?86:(x*5+y)&255;
      rgba[k+2]=base?10:144;
      rgba[k+3]=255;
    }
  put(true,false);
  put(false,false);
  rgba[0]=40; rgba[4*w+2]=100; rgba[rgba.length-2]=11;
  put(true,false);
  put(true,true,true);
  put(true,true,true);
  put(false,false);
  const stream=Buffer.concat([getHeaders(),...parts]);
  assert.equal(createHash('sha256').update(stream).digest('hex'),expected[name]);
  if(process.env.DUMP){
    writeFileSync(new URL(name+'.h264',dump),stream);
    writeFileSync(new URL(name+'.rgba',dump),Buffer.concat(raw));
  }
  console.log(w+'x'+h,stream.length+' bytes');
}
exercise(2,2,30,'tiny');
exercise(146,98,25,'edge');
exercise(1080,1920,30,'tall');
exercise(1920,1080,30,'wide');
const p=start(320,180,15);
const pixels=Buffer.alloc(320*180*4,220);
for(let i=0;i<121;i++) frame(p,pixels,i%60===0);
e.avc_free();
assert.equal(e.avc_encode(false),0);
console.log('Blood AVC checks passed');

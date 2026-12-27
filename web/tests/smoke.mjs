import {createBloodAVC} from '../../docs/studio/blood-avc.js'
import {writer,table} from '../../docs/studio/mp4.js'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const read=n=>fs.readFileSync(new URL('../../docs/studio/blood-'+n+'.wasm',import.meta.url))
const m=await writer(read('isom')),v=await createBloodAVC(read('avc'))
const w=1920,h=1080,fps=30,p=v.avc_init(w,h,fps),sizes=[],audio=[],parts=[]
assert(p)
const img=new Uint32Array(v.memory.buffer,p,w*h)
const t=performance.now()
img.fill(0xff663322)
for(let i=0;i<30;i++){
 img.fill(0xff1267fa,i*32000,i*32000+32000)
 const n=v.avc_encode(+!i);assert(n);sizes.push((n|(v.avc_key()?0x80000000:0))>>>0)
 parts.push(new Uint8Array(v.memory.buffer,v.avc_output(),n).slice())
}
console.log('Blood AVC',performance.now()-t,'ms per second at 1080p')
const config=new Uint8Array(v.memory.buffer,v.avc_config(),v.avc_config_size()).slice()
const pcm=Int16Array.from({length:96000},(_,i)=>Math.round(12000*Math.sin(i*.03)))
for(let i=0;i<pcm.length;i+=8192){
 const packet=m(pcm.subarray(i,i+8192),2);audio.push(packet.length);parts.push(packet)
}
const s=table(w,h,fps,config,sizes,audio,1)
const file=Buffer.concat([m(s,0),...parts,m(s,1)])
console.log('sample bytes',file.length)
if(process.argv[2]){fs.writeFileSync(process.argv[2],file);fs.writeFileSync(process.argv[2]+'.pcm',pcm)}

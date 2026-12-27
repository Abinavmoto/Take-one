// Node 22+. Independent decoder verification only. FFmpeg/ffprobe are test
// utilities, not part of the application or either H.264 encoding mode.
import {createBloodAVC} from '../../docs/studio/blood-avc.js'
import {spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const wasm=await WebAssembly.compile(readFileSync(new URL('../../docs/studio/blood-avc.wasm',import.meta.url)))
const annex=Buffer.from([0,0,0,1])
function run(program,args,input,maxBuffer=256*1024**2){
  const r=spawnSync(program,args,{input,maxBuffer})
  if(r.error)throw r.error
  if(r.status)throw Error(r.stderr.toString())
  return r.stdout
}
function video(args,input){return run('ffmpeg',['-nostdin','-v','error','-xerror','-threads','1',...args],input)}
function decode(stream){return video(['-f','h264','-i','-','-threads','1','-pix_fmt','yuv420p','-f','rawvideo','-'],stream)}
async function encode(mode,src,w,h,count,force){
  const enc=await createBloodAVC(wasm)
  const ptr=enc.avc_init(w,h,30,mode)
  assert(ptr)
  const bytes=w*h*4, cols=Math.ceil(w/16), rows=Math.ceil(h/16)
  const raw=new Uint8Array(enc.memory.buffer)
  const parts=[],refs=[]
  let ms=0
  for(let i=0;i<count;i++){
    raw.set(src.subarray(i*bytes,(i+1)*bytes),ptr)
    const start=performance.now()
    const n=enc.avc_encode(!!force&&i===force)
    assert(n)
    const offset=enc.avc_output()
    parts.push(annex,Buffer.from(raw.subarray(offset+4,offset+n)))
    ms+=performance.now()-start
    if(mode==='balanced'){
      // Verify the exact closed-loop reference, including accumulated
      // quantization after P slices and a reset when a keyframe is forced.
      const frame=Buffer.alloc(w*h*3/2)
      const ref=ptr+bytes*2
      for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
        const base=ref+(row*cols+col)*384
        for(let plane=0;plane<3;plane++){
          const size=plane?8:16,width=plane?w/2:w,height=plane?h/2:h
          const from=base+[0,256,320][plane]
          const to=[0,w*h,w*h*5/4][plane]
          for(let j=0;j<Math.min(size,height-row*size);j++){
            const s=from+j*size
            frame.set(raw.subarray(s,s+Math.min(size,width-col*size)),to+(row*size+j)*width+col*size)
          }
        }
      }
      refs.push(frame)
    }
  }
  const head=enc.avc_config(),cfg=Buffer.from(raw.subarray(head,head+enc.avc_config_size()))
  const stop=8+cfg.readUInt16BE(6)
  const stream=Buffer.concat([annex,cfg.subarray(8,stop),annex,cfg.subarray(stop+3),...parts])
  const decoded=decode(stream)
  assert.equal(decoded.length,w*h*count*3/2)
  const span=w*h*3/2
  for(const [idx,ref] of refs.entries()){
    const dst=decoded.subarray(idx*span,(idx+1)*span)
    if(!dst.equals(ref)){
      const at=ref.findIndex((x,k)=>x!==dst[k])
      throw Error('Decode mismatch at '+[w,h,idx,at,ref[at],dst[at]].join(','))
    }
  }
  enc.avc_free()
  return {decoded,ms,size:stream.byteLength}
}
async function compare(name,src,w,h,count,key=0){
  const a=await encode('exact',src,w,h,count,key)
  const b=await encode('balanced',src,w,h,count,key)
  let mse=0,yerr=0
  const frame=w*h*3/2
  for(let i=0;i<count;i++){
    for(let j=0;j<frame;j++){
      const at=i*frame+j
      const d=a.decoded[at]-b.decoded[at]
      mse+=d*d
      if(j<w*h)yerr+=d*d
    }
  }
  const psnr=10*Math.log10(255**2*a.decoded.length/mse)
  const ypsnr=10*Math.log10(255**2*w*h*count/yerr)
  console.log(JSON.stringify({name,w,h,count,exactBytes:a.size,balancedBytes:b.size,ratio:a.size/b.size,
    exactMs:a.ms,balancedMs:b.ms,psnr,ypsnr}))
  assert(psnr>33)
  return a.size/b.size
}
for(const [w,h] of [[2,2],[106,70],[192,112],[64,208]]){
  const count=32,src=Buffer.alloc(w*h*4*count)
  let seed=897
  for(let f=0;f<count;f++)for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const p=((f*h+y)*w+x)*4
    const noise=f>=26
    if(f>0&&f%5===0){
      src.copy(src,p,p-w*h*4,p-w*h*4+4)
      continue
    }
    for(let j=0;j<3;j++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0
      src[p+j]=noise?(seed>>>24):f<4?110+f*6+j*y:
        (x>8+3*f&&x<54+3*f&&y>h/7&&y<h*5/7)?[220,45,11][j]:(x+j*y+f*2)&255
    }
    src[p+3]=255
  }
  await compare('fixture',src,w,h,count,12)
}
if(process.argv[2]){
  const file=process.argv[2], count=+(process.argv[3]||12)
  assert(count>=2&&count<=24)
  const details=JSON.parse(run('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','json',file]))
  const {width:w,height:h}=details.streams[0]
  const src=video(['-i',file,'-frames:v',String(count),'-threads','1','-pix_fmt','rgba','-f','rawvideo','-'])
  assert.equal(src.length,count*w*h*4)
  const ratio=await compare('video',src,w,h,count)
  if(ratio<=1)console.warn('This source did not benefit from prediction.')
}

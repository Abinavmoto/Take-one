import {audioStream} from './interview-demux.js'

let source
onmessage=async({data:{blob,start,len}})=>{
  let decoder,failed,planes,rate,cursor,invalid=false,wake,covered=0
  try{
    if(blob)source=audioStream(blob)
    const {config,packets}=source
    if(!(await AudioDecoder.isConfigSupported(config)).supported)throw Error('No WebCodecs decoder')
    const from=start/30,to=(start+len)/30
    // A little rounding jitter is normal in millisecond WebM timestamps.
    // Large discontinuities must never turn into "successfully indexed" silence.
    const fail=error=>{failed=error;wake?.()}
    decoder=new AudioDecoder({error:fail,output:audio=>{
      try{
        rate??=audio.sampleRate
        const channels=audio.numberOfChannels
        if(rate!==audio.sampleRate||channels>2||rate>96000)throw Error('Unsupported audio format change')
        if(!planes){
          planes=Array.from({length:channels},()=>new Float32Array(Math.round(len*rate/30)))
          covered=Math.max(0,Math.round(((source.leading||0)-from)*rate))
        }
        if(planes.length!==channels)throw Error('Audio channel count changed')
        let at=Math.round((audio.timestamp/1e6-from)*rate)
        if(cursor!=null&&Math.abs(at-cursor)<=rate*.002)at=cursor
        const skip=Math.max(0,-at),stop=at+audio.numberOfFrames
        if(stop>0&&at<planes[0].length&&at>covered+rate*.002)invalid=true
        const count=Math.min(stop,planes[0].length)-at-skip
        if(count>0)for(let i=0;i<channels;i++){
          audio.copyTo(planes[i].subarray(at+skip,at+skip+count),
            {format:'f32-planar',planeIndex:i,frameOffset:skip,frameCount:count})
        }
        if(count>0)covered=Math.max(covered,stop)
        cursor=stop
      }catch(e){fail(e)}finally{audio.close()}
    }})
    if(to<=source.leading){
      // A leading empty MP4 edit explicitly declares an interval without audio.
      rate=48000
      const planes=Array.from({length:config.numberOfChannels},()=>new Float32Array(len*1600))
      postMessage({planes,rate,reader:'MP4 · empty edit'},planes.map(p=>p.buffer))
      return
    }
    decoder.configure(config)
    decoder.ondequeue=()=>wake?.()
    let previous=-1
    for(const {time,data} of packets(from,to)){
      while(!failed&&decoder.decodeQueueSize>=24)await new Promise(resolve=>wake=resolve)
      if(failed)throw failed
      decoder.decode(new EncodedAudioChunk({type:'key',timestamp:Math.round(time*1e6),data}))
      const progress=Math.floor(100*(time-from)/(to-from))
      if(progress>previous){postMessage({progress:Math.min(1,progress/100)});previous=progress}
    }
    await decoder.flush()
    if(failed)throw failed
    if(invalid||!planes||!covered||covered<planes[0].length-rate/30-1){
      postMessage({missing:true,error:'The requested range has missing audio. Check the source and retry.'})
      return
    }
    postMessage({planes,rate,reader:'WebCodecs · '+config.codec},planes.map(p=>p.buffer))
  }catch(error){postMessage({error:error.message})}
  finally{if(decoder&&decoder.state!=='closed')decoder.close()}
}

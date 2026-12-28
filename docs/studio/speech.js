// Headless speech helpers. Import these from automation; they do not open a dialog
// and they do not download a model until the matching function is called.
import {FPS,lane,make} from './edit.js'
import {clipAudio} from './clip-audio.js'
import {recognize} from './transcribe-engine.js'
import {speakScript,splitPhrases,ttsVoices,ttsPack,ttsCached} from './tts-engine.js'

export {speakScript,splitPhrases,ttsVoices,ttsPack,ttsCached,recognize}

export async function transcribeClips(project,clips,options={}){
  const list=(Array.isArray(clips)?clips:[clips]).filter(Boolean)
  if(!list.length)throw Error('Choose a recording with speech.')
  const sources=await clipAudio(project,list,options)
  return recognize(sources,{
    language:options.language||'en',
    files:options.files||[],
    signal:options.signal,
    width:options.width??(project.tall?29:42),
    progress:options.progress
  })
}

export function captionClipsFromCues(cues,{start=0}={}){
  return cues.flatMap(cue=>{
    const text=String(cue.text||'').trim()
    if(!text)return []
    const at=Number.isInteger(cue.start)?cue.start:start+Math.round((cue.start||0)*FPS)
    const len=Number.isInteger(cue.len)?cue.len:Math.max(1,Math.round(((cue.end??cue.start)-cue.start)*FPS))
    return [make('text',text,at,Math.max(1,len),{size:52,y:35,color:'#ff594d',highlight:''})]
  })
}

export function captionClipsFromSpeech(spoken,{start=0}={}){
  return spoken.phrases.map((phrase,i)=>{
    const from=start+phrase.startFrame
    const next=spoken.phrases[i+1]
    const until=start+(next?next.startFrame:spoken.frames)
    return make('text',phrase.text,from,Math.max(1,until-from),{size:52,y:35,color:'#ff594d',highlight:''})
  })
}

export function voiceoverClip(asset,spoken,{start=0}={}){
  return make('audio',asset.name,start,asset.len,{src:asset.id,max:asset.len})
}

export function captionLane(clips,name='Voice-over captions'){
  const track=lane(name,'text')
  track.clips=clips
  return track
}

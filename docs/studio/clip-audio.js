import {media,interviewClip,canUseAudio} from './media.js'
export {canUseAudio}

export async function clipAudio(p,clips,{signal,progress}={}){
  signal?.throwIfAborted()
  let inputs=media
  const wanted=clips.filter(c=>interviewClip(p,c)&&!media.get(c.src)?.audio)
  if(wanted.length){
    const {draftAudio}=await import('./interview-batch.js')
    signal?.throwIfAborted()
    // Source analysis can inspect a muted selection without changing the
    // track mix. Decode only the selected source range, including handles.
    const scope={...p,tracks:[{clips:wanted.map(c=>({...c,volume:1}))}]}
    inputs=await draftAudio(scope,{signal,progress,preview:true})
    signal?.throwIfAborted()
  }
  return clips.map(clip=>{
    if(!canUseAudio(p,clip))throw Error('Audio unavailable for this clip. Check the source or relink the original interview.')
    const asset=inputs.get(clip.src)
    if(asset.audio)return {clip,buffer:asset.audio}
    const slice=asset.interviewAudio
    if(!slice||slice.start>clip.off||slice.end<clip.off+clip.len)
      throw Error('The interview audio does not cover this clip. Reload its source and retry.')
    // Recognition and audition share the same buffer-relative offset.
    // Keep source offsets in the actual timeline untouched.
    return {clip:{...clip,off:clip.off-slice.start},buffer:slice.buffer}
  })
}

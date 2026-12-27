// Interpolate in original source time, including after ripple cuts.
// A lost sample cannot lend its location to another shot.
export function focusAt(track,at){
  const path=track?.path
  if(!path?.length||at<path[0].at||at>path.at(-1).at)return null
  let lo=0,hi=path.length
  while(lo+1<hi){
    const mid=(lo+hi)>>1
    if(path[mid].at<=at)lo=mid
    else hi=mid
  }
  const a=path[lo],b=path[hi]
  if(a.confidence<.2)return null
  if(!b||b.confidence<.2||track.cuts?.includes(b.at))return a
  const t=(at-a.at)/(b.at-a.at)
  return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t}
}

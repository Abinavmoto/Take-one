import {clip,groupMembers,frameText,uid,fit,duration,end,cutRanges,syncSourceRanges,copySavedFraming} from './edit.js'

// Keep members on their own lanes. Validate the entire edit before the
// caller takes its single undo snapshot, including clips on hidden tracks.
function selection(p,id){
  const selected=clip(p,id),members=groupMembers(p,selected)
  if(!members.length)return null
  const set=new Set(members)
  const lanes=p.tracks.map(track=>({track,clips:track.clips.filter(c=>set.has(c))})).filter(l=>l.clips.length)
  return {selected,members,set,lanes,first:Math.min(...members.map(c=>c.start)),last:Math.max(...members.map(end))}
}
export function planGroupMove(p,id,delta){
  const s=selection(p,id)
  if(!s||!Number.isInteger(delta))return null
  delta=Math.max(-s.first,delta)
  if(s.last+delta>108000)return null
  for(const {track,clips} of s.lanes){
    const others={clips:track.clips.filter(c=>!s.set.has(c))}
    if(clips.some(c=>!fit(others,{...c,start:c.start+delta})))return null
  }
  return {members:s.members,delta,apply(){
    for(const c of s.members)c.start+=delta
    for(const {track} of s.lanes)track.clips.sort((a,b)=>a.start-b.start)
    syncSourceRanges(p)
  }}
}
export function duplicateSelection(p,id){
  const s=selection(p,id)
  if(!s)return null
  const delta=s.last-s.first
  for(const {track,clips} of s.lanes){
    if(clips.some(c=>!fit(track,{...c,id:null,start:c.start+delta})))return null
  }
  return ()=>{
    let result
    const group=s.members.length>1?uid():null
    for(const {track,clips} of s.lanes){
      for(const c of clips){
        const q={...structuredClone(c),id:uid(),start:c.start+delta}
        if(group)q.group=group
        else delete q.group
        track.clips.push(q)
        copySavedFraming(p,c.id,q.id)
        if(c===s.selected)result=q.id
      }
      track.clips.sort((a,b)=>a.start-b.start)
    }
    syncSourceRanges(p)
    return result
  }
}
export function deleteSelection(p,id,ripple=false){
  const s=selection(p,id)
  if(!s)return
  if(ripple){
    // Remove the same interval from every track, including hidden media.
    cutRanges(p,[[0,s.first],[s.last,duration(p)]])
    return
  }
  for(const {track} of s.lanes)track.clips=track.clips.filter(c=>!s.set.has(c))
  for(const view of Object.values((p.interview||p).framing||{}))for(const c of s.members)delete view[c.id]
  syncSourceRanges(p)
}

export function groupPanel({p,selected,modal,esc,notify,title,close,commit}){
  if(!selected)return
  const s=selection(p,selected.id)
  const choices=[]
  for(const t of p.tracks)for(const c of t.clips){
    if(c===selected)continue
    if(!s.set.has(c)&&(c.group||end(c)<=s.first||c.start>=s.last))continue
    const caption=c.kind==='text'&&(!c.motion||c.motion.kind==='title'&&!c.motion.decorative)
    choices.push({c,track:t.name,checked:s.set.has(c)||(!selected.group&&caption&&!t.hidden)})
  }
  if(!choices.length&&!selected.group)return notify('Add an overlapping clip or caption to group with this selection.')
  title(selected.group?'Edit clip group':'Group clips',`
    <p style="overflow-wrap:anywhere">Choose clips to move, split or delete with <strong>${esc(selected.name)}</strong>. Trim each clip separately.</p>
    <div style="max-height:38vh;overflow:auto">
      ${choices.map(({c,track,checked},i)=>`<label class="check"><input type="checkbox" data-member="${i}" ${checked?'checked':''}>
        <span style="overflow-wrap:anywhere">${esc(c.name)}<br><small>${esc(track)} · ${frameText(c.start)} – ${frameText(end(c))}</small></span>
      </label>`).join('')}
    </div>
    <footer>${selected.group?'<button id="ungroup" class="push">Ungroup</button>':''}
    <button id="cancelGroup">Cancel</button><button class="primary" id="saveGroup">${selected.group?'Update':'Group'}</button></footer>`)
  const checks=[...modal.querySelectorAll('[data-member]')]
  const save=modal.querySelector('#saveGroup')
  const update=()=>save.disabled=!checks.some(box=>box.checked)
  for(const box of checks)box.onchange=update
  update()
  function apply(members){
    commit(()=>{
      for(const c of s.members)delete c.group
      if(members.length){
        const group=uid()
        for(const c of [selected,...members])c.group=group
      }
    })
    close()
  }
  if(selected.group)modal.querySelector('#ungroup').onclick=()=>apply([])
  modal.querySelector('#cancelGroup').onclick=close
  save.onclick=()=>apply(checks.filter(box=>box.checked).map(box=>choices[box.dataset.member].c))
}

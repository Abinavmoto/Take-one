import {make,project,lane,cutRanges,clamp,end,FPS} from './edit.js'
import {captionYForInset} from './inset.js'

export const words=s=>s.normalize('NFC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu)||[]
const themes={
  motivation:'try failure fail risk build hard difficult impossible believe success learn never start change important முயற்சி வெற்றி தோல்வி கடினம் நம்பிக்கை முடியும்',
  engineering:'why how problem because machine design result speed motion motor data error fix எப்படி ஏன் இயந்திரம் பிரச்சினை',
  story:'when first then before remember finally story because lesson once thought realized பிறகு முதலில் நினைவு கதை'
}
function terms(theme,keywords){
  return new Set(words(keywords||themes[theme]||themes.story))
}
let localBytes
async function kernel(bytes,n){
  if(!bytes){
    // Both themes and every checkpoint reuse the same local artifact.
    localBytes??=fetch(new URL('./blood-cuts.wasm',import.meta.url)).then(reply=>{
      if(!reply.ok)throw Error('Shorts engine unavailable.')
      return reply.arrayBuffer()
    }).catch(error=>{localBytes=null;throw error})
    bytes=await localBytes
  }
  const {instance:{exports:e}}=await WebAssembly.instantiate(bytes)
  e.__wasm_call_ctors?.()
  const size=Math.max(8,n)
  const a=e.blood_alloc(size*4,16),b=e.blood_alloc((size+2)*4,16)
  if(!a||!b)throw Error('Could not allocate short selection.')
  return {e,a,b,input:new Uint32Array(e.memory.buffer,a,size),out:new Uint32Array(e.memory.buffer,b,size+2)}
}
// Return every start in source order. Each section sees its own bounds in
// Blood, so an unresolved interval can never contribute to a neighbor's score.
export async function scoreShorts(cues,goal,{theme='motivation',keywords='',bytes,split}={}){
  const n=cues.length
  if(!n)return []
  if(n>16000)throw Error('Choose a smaller subtitle range.')
  const {e,a,b,input,out}=await kernel(bytes,n*5)
  const match=terms(theme,keywords)
  for(const [i,c] of cues.entries()){
    if(!Number.isInteger(c.start)||c.start<0||!Number.isInteger(c.len)||c.len<1||end(c)>864000)throw Error('Invalid cue time.')
    const w=words(c.text)
    input.set([c.start,end(c),w.length,w.filter(s=>match.has(s)).length,+/[.!?…।]["'”]?\s*$/u.test(c.text)],i*5)
  }
  const scores=[]
  for(let i=0;i<n;){
    let j=i+1
    while(j<n&&!split?.(cues[j-1],cues[j]))j++
    if(e.short_rank(a+20*i,(j-i)*5,b,(j-i)*2,goal)!==j-i)throw Error('Review overlapping captions or duration.')
    for(let k=0;k<j-i;k++)scores.push({until:i+out[k*2],score:out[k*2+1]})
    i=j
  }
  return scores
}
const terminal=text=>/[.!?…।]["'”]?\s*$/u.test(text)
const speaker=/^(?:herald|attendee|speaker)\s*:/i
const continueWord=/^(?:and|or|but|of|to|the|a|an|that|which|who|whom|whose|probably|because|if|when|while|with|without|for|in|on|at|from|as|it|its|this|these|those|they|them|their|we|you|he|she|is|are|was|were|be|been|being|have|has|had|do|does|did|will|would|can|could|should|may|might|must|not|also|then|than|into|about|over|after|before|there|here|just|really|very|more|most|some|any|all|our|my|your|see|come|yeah|oh|uh|um|ah)\b/i
const unfinishedEnd=/\b(?:not|never|only|unless|except|if|because|but|with|without|than|the|a|an|to|and|or|no|about|in|of|for|on|at|from|as|by|into|over|their|its|our|your|my|will|can|could|should|would)\s*$/i

// Auto captions often break mid-sentence. A thought starts after a stop, a
// speaker label, a capital, or a pause that is not a continuation fragment.
export function thoughtStart(cues,i){
  if(i<=0)return true
  const prev=cues[i-1],cur=cues[i],text=String(cur.text||'').trim()
  if(terminal(prev.text)||/[.!?…]["'”]?\s+\S/u.test(prev.text))return true
  if(speaker.test(text))return true
  if(/^\p{Lu}/u.test(text)&&!/^I(?:\b|'m|'d|'ll|'ve)/u.test(text))return true
  const gap=cur.start-end(prev)
  if(unfinishedEnd.test(prev.text)&&gap<90)return false
  if(continueWord.test(text)&&gap<45)return false
  if(gap>=12)return true
  return false
}
export function thoughtEnd(cues,j){
  if(j>=cues.length)return true
  return thoughtStart(cues,j)||terminal(cues[j-1].text)
}
function snapStart(cues,i,limit){
  if(thoughtStart(cues,i))return i
  let back=i,fwd=i
  while(back>0&&!thoughtStart(cues,back))back--
  while(fwd<cues.length-1&&!thoughtStart(cues,fwd))fwd++
  const backDist=cues[i].start-cues[back].start,fwdDist=cues[fwd].start-cues[i].start
  if(thoughtStart(cues,back)&&backDist<=6*FPS)return back
  if(thoughtStart(cues,fwd)&&fwdDist<=limit)return fwd
  if(thoughtStart(cues,back)&&backDist<=limit)return back
  return i
}
function snapEnd(cues,start,until,goal){
  let j=Math.max(start+1,until)
  const max=Math.max(goal*1.25,goal+8*FPS)
  while(j<cues.length&&!thoughtEnd(cues,j)&&end(cues[j])-cues[start].start<=max)j++
  if(!thoughtEnd(cues,j)){
    let k=j
    while(k>start+1&&!thoughtEnd(cues,k))k--
    if(thoughtEnd(cues,k)&&end(cues[k-1])-cues[start].start>=goal*.5)j=k
  }
  return Math.min(cues.length,Math.max(start+1,j))
}
export function snapExcerpt(cues,i,until,goal){
  const start=snapStart(cues,i,Math.max(goal,20*FPS))
  const stop=snapEnd(cues,start,until+(start-i),goal)
  return {i:start,until:stop}
}

export async function rankShorts(cues,goal,options){
  const scores=await scoreShorts(cues,goal,options)
  const possible=scores.map(({until:j,score},i)=>{
    const snapped=snapExcerpt(cues,i,j,goal)
    const a=snapped.i,b=snapped.until
    return {start:cues[a].start,end:end(cues[b-1]),score,text:cues.slice(a,Math.min(b,a+3)).map(x=>x.text).join(' ').slice(0,148)}
  }).sort((a,b)=>b.score-a.score||a.start-b.start)
  const picks=[]
  for(const r of possible){
    if(picks.length>=5)break
    if(picks.some(p=>r.start<p.end&&p.start<r.end))continue
    if(picks.length&&r.end-r.start<goal*.5)continue
    if(r.end-r.start<Math.min(goal*.45,8*FPS))continue
    picks.push(r)
  }
  return picks
}
export async function approvedRanges(first,last,removals=[],bytes){
  if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||first<0||last<=first||last>864000||last-first>108000)
    throw Error('Choose a valid excerpt up to one hour long.')
  const sorted=[...removals].sort((a,b)=>a.start-b.start)
  if(sorted.length>16000)throw Error('Try fewer cuts.')
  const n=sorted.length*2
  const {e,a,b,input,out}=await kernel(bytes,n)
  sorted.forEach(({start,end},i)=>{
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<=start||end>864000)throw Error('Invalid cut.')
    input.set([start,end],i*2)
  })
  const count=e.short_keep(a,n,b,n+2,first,last)
  if(!count)throw Error('The proposed cuts leave no footage. Keep at least one section.')
  return Array.from({length:count},(_,i)=>[out[2*i],out[2*i+1]])
}
export function mappedClip(asset,first,last,offset=0,extra={}){
  const at=Math.max(first,offset),until=Math.min(last,offset+asset.len)
  if(until<=at)throw Error(asset.name+' does not overlap the selected time. Review its offset.')
  return make(asset.kind,asset.name,at-first,until-at,{src:asset.id,off:at-offset,max:asset.len,...extra})
}
export function buildShort({main,cam,mic,camOffset=0,micOffset=0,first,last,ranges,tracking,cues=[],removed=[],broll,
  format='tall',look='cinema',theme='motivation',keywords='',brand='',headline='',corner='right',screen=false}){
  const p=project(false)
  p.tall=format==='tall'
  p.delivery=format
  p.name=(headline||main.name.replace(/\.[^.]*$/,'')+' · '+(first/FPS).toFixed(1)+'s').slice(0,90)
  const color='#ff594d',cinema=look==='cinema',kinetic=look!=='clean'
  const [captions,camera,picture,voice]=p.tracks
  picture.name=screen?'Screen':'Source'
  const style=cinema?{brightness:1.015,contrast:1.09,saturation:.88}:{}
  const video=mappedClip(main,first,last,0,{...style,fit:screen&&!tracking?'contain':'cover',volume:mic?0:1})
  if(tracking)video.tracking={...tracking,zoom:1.12}
  picture.clips.push(video)
  if(cam){
    camera.name='Webcam'
    camera.clips.push(mappedClip(cam,first,last,camOffset,{inset:corner,volume:0}))
  }
  if(mic){
    voice.name='Microphone'
    voice.clips.push(mappedClip(mic,first,last,micOffset))
  }
  const accents=terms(theme,keywords)
  const ordered=[...removed].sort((a,b)=>(b.occurrence||0)-(a.occurrence||0))
  const tall=format==='tall',fw=tall?540:960,fh=tall?960:540
  const captionY=cam?captionYForInset(fw,fh,{side:corner,lines:2}):30
  for(const cue of cues){
    const start=Math.max(first,cue.start),stop=Math.min(last,end(cue))
    if(start>=stop)continue
    let name=cue.text
    for(const word of ordered){
      if(word.start>=cue.start&&word.end<=end(cue)){
        const before=word.occurrence??0
        let seen=0
        name=name.replace(/[^\s]+/gu,token=>words(token)[0]===words(word.text)[0]&&seen++===before?'':token).replace(/[ \t]+/g,' ').trim()
      }
    }
    if(!name)continue
    const list=words(name)
    const highlight=list.find(w=>accents.has(w))||list.sort((a,b)=>b.length-a.length)[0]||''
    captions.clips.push(make('text',name,start-first,stop-start,{size:54,y:captionY,color,highlight,origin:cue.start,
      ...(kinetic?{motion:{kind:'title',span:stop-start}}:{})}))
  }
  cutRanges(p,ranges.map(([a,b])=>[a-first,b-first]))
  const len=end(picture.clips.at(-1))
  if(mic&&!voice.clips.length)throw Error('The mic has no audio in the retained ranges. Check its offset.')
  if(cam&&!camera.clips.length)throw Error('The webcam does not overlap any retained footage. Check its offset.')
  // Continuous title animations for phrases that straddled a deleted pause.
  const merged=[]
  for(const c of captions.clips){
    const prev=merged.at(-1)
    if(prev&&prev.origin===c.origin&&prev.name===c.name&&end(prev)===c.start)prev.len+=c.len
    else merged.push(c)
  }
  for(const c of merged){delete c.origin;c.off=0;if(c.motion)c.motion.span=c.len}
  captions.clips=merged
  const layer=(name,clips,type='text')=>{const t=lane(name,type);t.clips=clips;p.tracks.unshift(t)}
  if(broll&&len>15){
    const {asset,window}=broll
    const count=Math.min(90,Math.round(len*.27),asset.len)
    const aim=Math.floor(len*.45)
    const start=clamp(captions.clips.find(c=>c.start>=aim&&c.start<=len-count)?.start??aim,0,len-count)
    const off=asset.kind==='image'?0:clamp(Math.round((window.start+window.end-count)/2),0,asset.len-count)
    const t=lane('B-roll','picture')
    t.clips=[make(asset.kind,asset.name,start,count,{src:asset.id,off,max:asset.len,focus:[window.focusX,window.focusY],fit:'cover',volume:0,fade:Math.min(6,Math.floor(count/3)),...style})]
    p.tracks.splice(p.tracks.indexOf(picture),0,t)
  }
  function graphic(kind,name,start,span,props={},motion={}){
    return make('text',name,start,span,{size:60,color,...props,motion:{kind,span,decorative:true,...motion}})
  }
  if(headline)layer('Headline',[graphic('title',headline,0,Math.min(len,92),{y:-28},{hold:true})])
  if(brand)layer('Signature',[graphic('brand',brand,0,Math.min(len,100),{y:-16},{brand,detail:''})])
  if(cinema){
    const dips=[]
    for(const c of picture.clips.slice(1)){
      if(c.start>=6&&c.start+6<=len&&(!dips.length||c.start-end(dips.at(-1))>30))
        dips.push(graphic('dip','Dip',c.start-6,12))
    }
    if(dips.length)layer('Transitions',dips)
  }
  p.shortSource={src:main.id,first,last,ranges,format,cam:cam?.id,mic:mic?.id,camOffset,micOffset,theme,look,brand,keywords,headline,screen,corner}
  return p
}

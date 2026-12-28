// Source frames throughout. Recognition uses padded windows, but a seam
// contributes one ordered sequence, including genuine repeated words.
import {scoreShorts,words as tokens} from './cuts.js'
import {end,FPS} from './edit.js'

const center=w=>(w.start+w.end)/2
const terminal=text=>/[.!?…।]["'”]?\s*$/u.test(text)
const separate=(a,b)=>(a.section!=null&&b.section!=null&&a.section!==b.section)||b.start-end(a)>8*FPS
const pad=3*FPS

// Align only the six seconds shared by a neighboring pair. Token agreement
// beats simple time overlap. The monotone match keeps "no no" as two words.
function align(left,right,seam,flags){
  const n=left.length,m=right.length
  const matrix=Array.from({length:n+1},()=>new Float32Array(m+1))
  const key=w=>tokens(w.text).join(' ')
  const a=left.map(key),b=right.map(key)
  for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--){
    const x=left[i],y=right[j],d=Math.abs(center(x)-center(y))
    const overlap=Math.min(x.end,y.end)-Math.max(x.start,y.start)
    const match=a[i]===b[j]&&d<=10&&(overlap>0||d<=5)
    const conflict=overlap>=.6*Math.min(x.end-x.start,y.end-y.start)
    const weight=match?32-d:conflict?3:0
    matrix[i][j]=Math.max(matrix[i+1][j],matrix[i][j+1],matrix[i+1][j+1]+weight)
  }
  const chosen=[]
  let review=false
  function unmatched(w,owns,other){
    const near=Math.abs(center(w)-seam)<FPS
    if(near)review=true
    // A missing word near the cut can be consequential ("not"). Rescue a
    // lone reading if the owning window has no competing audio alignment.
    if(owns||near&&!other.some(v=>w.start<v.end&&v.start<w.end))chosen.push(w)
  }
  for(let i=0,j=0;i<n||j<m;){
    if(i<n&&matrix[i][j]===matrix[i+1][j]){
      unmatched(left[i],center(left[i])<seam,right)
      i++
    }else if(j<m&&matrix[i][j]===matrix[i][j+1]){
      unmatched(right[j],center(right[j])>=seam,left)
      j++
    }else{
      if(a[i]!==b[j])review=true
      const x=left[i++],y=right[j++]
      // Greater distance from the padded decode edge, then confidence.
      const delta=2*seam-center(x)-center(y)
      chosen.push((delta||((x.score??1)-(y.score??1)))>=0?x:y)
    }
  }
  if(review)flags.push(seam)
  return chosen.sort((x,y)=>x.start-y.start)
}

export function mergeWindows(windows){
  const ordered=[...windows].sort((a,b)=>a.start-b.start)
  const words=[],cues=[],flags=[]
  let section=0
  for(const [i,win] of ordered.entries()){
    const prev=ordered[i-1],next=ordered[i+1]
    if(win.start<0||win.start>=win.end||prev?.end>win.start)throw Error('Invalid interview checkpoints.')
    const joinLeft=prev?.end===win.start,joinRight=next?.start===win.end
    if(i&&!joinLeft)section++
    const mid=(win.start+win.end)/2
    const from=joinLeft?Math.min(mid,win.start+pad):win.start
    const to=joinRight?Math.max(mid,win.end-pad):win.end
    const band=(list,a,b)=>list.filter(w=>center(w)>=a&&center(w)<b)
    const chosen=band(win.words,from,to)
    if(joinRight){
      const until=Math.min((next.start+next.end)/2,win.end+pad)
      const tail=band(win.words,to,until),head=band(next.words,to,until)
      chosen.push(...align(tail,head,win.end,flags))
    }
    for(const w of chosen){
      const start=Math.max(w.start,words.at(-1)?.end||0,joinLeft?0:win.start)
      const stop=joinRight?Math.min(w.end,next.end):Math.min(w.end,win.end)
      if(start<stop)words.push({...w,start,end:stop,section})
    }
  }

  // Retain the speech pack's caption breaks away from stitched seams. Bound
  // regrouping by a short line even if a cache has only word-level times.
  const breaks=new Set()
  for(const win of ordered)for(const cue of win.cues||[]){
    if(cue.start>win.start+pad&&cue.start<win.end-pad)breaks.add(cue.start+1)
  }
  let at=0,join=0
  while(at<words.length){
    const first=words[at]
    let stop=at+1,text=first.text
    while(stop<words.length){
      const w=words[stop],p=words[stop-1]
      if(w.section!==first.section||breaks.has(w.start)||terminal(p.text)||w.start-p.end>=13||
        stop-at>=8||w.end-first.start>105||text.length+1+w.text.length>28)break
      text+=' '+w.text
      stop++
    }
    const last=words[stop-1],span=words.slice(at,stop)
    while(join<flags.length&&flags[join]<first.start-FPS)join++
    const score=span.reduce((s,w)=>s+(w.score??1),0)/span.length
    cues.push({start:first.start,len:last.end-first.start,text,section:first.section,score,
      uncertain:span.some(w=>w.score<.7),seam:flags[join]<=last.end+FPS})
    at=stop
  }
  return {words,cues,flags}
}

// Cache one positional index per transcript; corrections may mutate a cue
// in place. Search across adjacent lines, never over unindexed intervals.
const indexes=new WeakMap()
function index(cues){
  const cached=indexes.get(cues)
  if(cached?.lines.length===cues.length&&cached.lines.every((line,i)=>{
    const c=cues[i]
    return line.text===c.text&&line.start===c.start&&line.len===c.len&&line.section===c.section
  }))return cached
  const positions=new Map(),flat=[],owner=[],lines=[]
  for(const [i,c] of cues.entries()){
    if(i&&separate(cues[i-1],c))flat.push(null)
    const terms=tokens(c.text)
    lines.push({text:c.text,start:c.start,len:c.len,section:c.section,terms})
    for(const word of terms){
      if(!positions.has(word))positions.set(word,[])
      positions.get(word).push(flat.length)
      owner[flat.length]=i
      flat.push(word)
    }
  }
  const result={positions,flat,owner,lines}
  indexes.set(cues,result)
  return result
}
function excerpt(cues,i,j,score,reason,flags=[]){
  const slice=cues.slice(i,j)
  if(slice.some(c=>c.uncertain))flags.push('Check uncertain words')
  if(slice.some(c=>c.seam))flags.push('Check checkpoint join')
  return {start:cues[i].start,end:end(cues[j-1]),score,reason,flags,
    text:slice.map(c=>c.text).join(' '),
    before:i&&!separate(cues[i-1],cues[i])?cues[i-1].text:'',
    after:j<cues.length&&!separate(cues[j-1],cues[j])?cues[j].text:''}
}
export function searchInterview(cues,query,limit=50){
  const phrase=tokens(query),result=[]
  if(!phrase.length||limit<=0)return result
  const {positions,flat,owner}=index(cues)
  for(const pos of positions.get(phrase[0])||[]){
    if(!phrase.every((w,i)=>flat[pos+i]===w))continue
    const i=owner[pos],j=owner[pos+phrase.length-1]+1
    if(result.at(-1)?.start===cues[i].start)continue
    // Preserve the literal hit. Offer context separately so the user can
    // still locate and correct a single matching subtitle.
    const review=reviewContext(cues,cues[i].start,end(cues[j-1]))
    result.push(excerpt(cues,i,j,100,'Phrase match',review.flags))
    if(result.length>=limit)break
  }
  return result
}

const vocabulary=s=>new Set(tokens(s))
const themes={
  motivation:[
    'failure failures fail failed afraid fear difficult risk risks hard mistake mistakes struggle impossible setback problem தோல்வி பயம் கடினம் பிரச்சினை',
    'build built change never start started try tried practice work persistence persist chance courage believe kept again முயற்சி நம்பிக்கை மீண்டும் தொடங்கு',
    'learn learned learnt important advice success succeed finally lesson remember stop dream won possible win வெற்றி முடியும் பாடம்'
  ],
  engineering:[
    'problem constraint limit cost expensive challenge issue error bottleneck why failure failed tradeoff efficiency power பிரச்சினை சிக்கல் ஏன் செலவு',
    'mechanism machine engineering because design how engine motor manufacturing battery software hardware rocket factory testing test principles material materials production machines system architecture இயந்திரம் எப்படி வடிவமைப்பு காரணம்',
    'result fix solution solved speed motion data faster cheaper increase reduce reduced improve improved output measured performance தீர்வு முடிவு வேகம்'
  ]
}
const question=vocabulary('what how why who when where which can could would did does எப்படி ஏன் என்ன எது')
const reference=vocabulary('it this that these those they because so yes no exactly right also he she இது அது ஆம் இல்லை')
const caveat=vocabulary('but except unless however although actually instead yet otherwise whereas provided not only ஆனால் தவிர இல்லை')
const unfinished=vocabulary('not never only unless except if because but with without than the a to and or no about approximately இல்லை ஆனால்')
const units=vocabulary('dollars cents rupees percent kilograms kilometers miles meters seconds hours days years million billion watts kilowatts kg km kwh kw volts units')

const asks=(text,terms)=>/\?["'”]?\s*$/u.test(text)||(!terminal(text)&&question.has(terms[0]))
const dependent=terms=>reference.has(terms[0])||caveat.has(terms[0])
const linked=(terms,following)=>unfinished.has(terms.at(-1))||
  (/\p{N}/u.test(terms.at(-1)||'')&&units.has(following))

// Review source frames, not a suggestion's original score. Both manual
// trims and reopened drafts can differ from the proposed excerpt.
export function reviewContext(cues,start,stop,{missing=[],length=864000}={}){
  const flags=[],limit=296*FPS
  const gap=(a,b)=>missing.some(w=>w.start<b&&w.end>a)
  const blocked=message=>({flags:[message],blocked:true})
  if(!Number.isInteger(start)||!Number.isInteger(stop)||start<0||stop<=start||stop>length||stop-start>limit)
    return blocked('Choose a range within the recording, up to 296 seconds.')
  if(gap(start,stop))return blocked('This cut crosses an unindexed interval. Resume indexing or shorten it.')
  // A binary search keeps phrase lookup bounded even on long interviews.
  let lo=0,hi=cues.length
  while(lo<hi){
    const m=(lo+hi)>>1
    if(end(cues[m])<=start)lo=m+1
    else hi=m
  }
  let i=lo,j=i
  while(j<cues.length&&cues[j].start<stop)j++
  const joined=(a,b)=>a&&b&&!separate(a,b)&&!gap(end(a),b.start)
  const before=cues[i-1],first=cues[i],last=cues[j-1],after=cues[j]
  const selected=cues.slice(i,j)
  const adjacentGap=missing.some(w=>w.end<=start&&start-w.end<3*FPS||w.start>=stop&&w.start-stop<3*FPS)
  if(i===j){
    if(cues.length||adjacentGap)flags.push('No transcript covers this cut. Check the audio.')
    return {flags}
  }
  for(let k=i+1;k<j;k++){
    const a=cues[k-1],b=cues[k]
    if(a.section!=null&&b.section!=null&&a.section!==b.section)
      return blocked('This cut crosses a missing speech interval. Choose one side of the gap.')
  }
  if(adjacentGap||before&&!joined(before,first)||after&&!joined(last,after)||
    selected.some((c,k)=>k&&separate(selected[k-1],c)))
    flags.push('A transcript gap limits the surrounding context.')
  const uncertain=c=>c&&(c.seam||c.uncertain)
  const leftJoin=joined(before,first)&&uncertain(before),rightJoin=joined(last,after)&&uncertain(after)
  if(leftJoin||rightJoin||selected.some(uncertain))
    flags.push('Check uncertain words or a checkpoint join against the audio.')

  const isQuestion=c=>asks(c.text,tokens(c.text))
  const incomplete=(a,b)=>linked(tokens(a.text),tokens(b.text)[0])
  const qualifies=c=>caveat.has(tokens(c.text)[0])||
    /^(?:that said|on the other hand|even though|the caveat|(?:it|that|this) (?:only|depends|requires|is only|was only))\b/i.test(c.text)
  const continues=(a,b)=>!terminal(a.text)&&b.start-end(a)<12
  const questionBefore=joined(before,first)&&isQuestion(before)&&!isQuestion(first)
  const unclear=dependent(tokens(first.text))||/^(?:and|then|their|its|which|therefore)\b/i.test(first.text)||
    joined(before,first)&&incomplete(before,first)
  const qualification=joined(last,after)&&end(last)<=stop&&qualifies(after)
  // A trim that includes only a frame of the question or caveat must
  // not silently clear its warning.
  const clippedQuestion=start>first.start&&isQuestion(first)
  const clippedCaveat=stop<end(last)&&qualifies(last)
  const answer=joined(last,after)&&end(last)<=stop&&isQuestion(last)
  const unfinishedEnd=joined(last,after)&&end(last)<=stop&&incomplete(last,after)
  if(clippedQuestion)flags.push('The beginning of the question is outside the cut.')
  else if(questionBefore)flags.push('The preceding question is outside the cut.')
  else if(unclear)flags.push('The opening may depend on an earlier statement.')
  if(clippedCaveat)flags.push('The cut ends partway through a qualification.')
  else if(qualification)flags.push('A qualification follows this cut.')
  else if(answer)flags.push('The answer follows this question.')
  else if(unfinishedEnd)flags.push('The ending may omit a word or unit.')

  // Include the surrounding thought, including split subtitle fragments.
  // A gap may be reviewed in place, but must never be bridged automatically.
  if(questionBefore||unclear||leftJoin){
    while(i>0&&joined(cues[i-1],cues[i])){
      i--
      if(stop-cues[i].start>limit)break
      if(!i||(!continues(cues[i-1],cues[i])&&!isQuestion(cues[i-1])&&
        !dependent(tokens(cues[i].text))))break
    }
  }
  if(qualification||answer||unfinishedEnd||rightJoin){
    while(j<cues.length&&joined(cues[j-1],cues[j])){
      j++
      if(end(cues[j-1])-start>limit)break
      if(!cues[j]||(!continues(cues[j-1],cues[j])&&!qualifies(cues[j])&&
        !incomplete(cues[j-1],cues[j])&&!isQuestion(cues[j-1])))break
    }
  }
  const from=i<lo||clippedQuestion?cues[i].start:start,to=cues[j-1]!==last||clippedCaveat?end(cues[j-1]):stop
  if(from===start&&to===stop)return {flags}
  if(to-from>limit||to>length||gap(from,to)){
    flags.push('The extra context exceeds the available range. Adjust the cut manually.')
    return {flags}
  }
  return {flags,include:[from,to]}
}

// Blood looks ahead at most 512 ends and one subsequent cue for the
// boundary test. Include the preceding cue too, but own each start once.
async function scorePages(cues,goal,options){
  const result=[]
  for(let i=0;i<cues.length;i+=15000){
    const base=Math.max(0,i-1),stop=Math.min(i+15000,cues.length)
    const page=cues.slice(base,stop+512)
    const raw=await scoreShorts(page,goal,{...options,split:separate})
    for(let k=i;k<stop;k++){
      const {until,score}=raw[k-base]
      result.push({until:base+until,score})
    }
  }
  return result
}

function boundaries(cues,lines){
  return lines.map(({text,terms},i)=>{
    const prev=cues[i-1],next=cues[i+1],c=cues[i]
    const first=!prev||separate(prev,c),last=!next||separate(c,next)
    const following=lines[i+1]?.terms[0]
    const asking=asks(text,terms)
    const bridge=!last&&(asking||caveat.has(following)||linked(terms,following))
    const close=last||terminal(text)||next.start-end(c)>=12
    return {first,last,asks:asking,bridge,close,dependent:dependent(terms)}
  })
}

// Permit several natural endings near Blood's proposal. Don't end on a
// question, before a qualification or halfway through a number + unit.
function candidates(cues,edges,raw,goal){
  const spans=[]
  const extra=Math.min(goal,15*FPS),max=Math.max(goal*1.2,goal+extra)
  const safe=i=>edges[i].close&&!edges[i].bridge
  for(let k=0;k<raw.length;k++){
    let i=k
    while(!edges[i].first&&(!safe(i-1)||edges[i].dependent)&&
      cues[k].start-cues[i-1].start<=extra)i--
    if(!edges[i].first&&!safe(i-1)&&!edges[k-1].bridge)i=k
    const {until,score}=raw[k]
    let a=until-1,b=a
    while(a>i&&!safe(a)&&end(cues[a])-cues[i].start>goal*.65)a--
    while(!edges[b].last&&!safe(b)&&end(cues[b+1])-cues[i].start<=max)b++
    for(const last of new Set([a,b,until-1])){
      const len=end(cues[last])-cues[i].start
      if(edges[last].bridge||edges[last].asks||len>max)continue
      if(len<goal*.5&&!(edges[i].first&&edges[last].last&&len>=Math.min(3*FPS,goal)))continue
      if(!safe(last)&&(safe(b)||safe(a)))continue
      spans.push({i,j:last+1,score,len})
    }
  }
  return spans
}

function similar(a,b){
  if(Math.min(a.size,b.size)<.8*Math.max(a.size,b.size))return false
  let common=0
  for(const word of a)if(b.has(word))common++
  return common>=.8*(a.size+b.size-common)
}

export async function rankInterview(cues,goal,{theme='motivation',keywords='',bytes,limit=10}={}){
  if(!cues.length||limit<=0)return []
  if(!Number.isSafeInteger(goal)||goal<15||goal>90*FPS)throw Error('Choose a short up to 90 seconds.')
  for(let i=1;i<cues.length;i++)if(cues[i].start<end(cues[i-1]))throw Error('Review overlapping captions.')
  const stages=themes[theme]||themes.motivation,groups=stages.map(vocabulary)
  const focus=keywords.trim()||stages.join(' '),terms=vocabulary(focus)
  const raw=await scorePages(cues,goal,{theme,keywords:focus,bytes})
  const {lines}=index(cues),edges=boundaries(cues,lines)
  const features=lines.map(({terms:line},i)=>{
    const c=cues[i]
    const reliability=Number.isFinite(c.score)?c.score:c.uncertain==null?null:(c.uncertain ? .5 : 1)
    const mask=groups.reduce((m,g,k)=>line.some(w=>g.has(w))?m|(1<<k):m,0)
    return {mask,reliability,hit:line.some(w=>terms.has(w))}
  })
  const ranked=[]
  for(const {i,j,score:base,len} of candidates(cues,edges,raw,goal)){
    let mask=0,hits=0,confidence=0,count=0
    for(let k=i;k<j;k++){
      const f=features[k]
      mask|=f.mask
      if(f.hit)hits++
      if(f.reliability!=null){confidence+=f.reliability;count++}
    }
    if(!hits)continue
    const open=edges[i].first||edges[i-1].close&&!edges[i-1].bridge
    const close=edges[j-1].close
    const structure=Number(!!(mask&1))+Number(!!(mask&2))+Number(!!(mask&4))
    const fit=Math.max(0,1-Math.abs(1-len/goal))
    // Blood max = 160 + 200 + 600 + 100 + 160 + 280. SRTs have
    // no recognition confidence, so leave that factor out entirely.
    const complete=10*Number(open&&!edges[i].dependent)+10*Number(close)+10*fit
    const relevance=keywords.trim()?Math.min(1,hits/2):structure/3
    const score=30*base/1500+complete+20*relevance+5*(open+close)+(count?10*confidence/count:0)
    ranked.push({i,j,score:Math.round(score*1000/(count?100:90))/10,open,close})
  }
  ranked.sort((a,b)=>b.score-a.score||a.i-b.i||a.j-b.j)
  const picks=[],previous=[]
  for(const {i,j,score,open,close} of ranked){
    if(picks.some(p=>cues[i].start<p.end&&end(cues[j-1])>p.start))continue
    const bag=new Set()
    for(let k=i;k<j;k++)for(const word of lines[k].terms)bag.add(word)
    if(previous.some(set=>similar(bag,set)))continue
    const matches=[...bag].filter(w=>terms.has(w)).slice(0,4)
    const flags=[]
    if(!open||edges[i].dependent)flags.push('Check lead-in')
    if(!close)flags.push('Check ending')
    const reason=matches.join(' · ')+(edges[i].asks?' · includes question':'')
    picks.push(excerpt(cues,i,j,score,reason,flags))
    previous.push(bag)
    if(picks.length>=limit)break
  }
  return picks
}

import {FPS,clamp,make,modelDefaults,project,end,lane} from './edit.js'
import {part,preset} from './solid.js'

export const examples=[
  ['Gearbox','Create a 60-second gearbox explainer for YouTube and X. Show the gears turning, zoom into the teeth, explode the assembly and highlight the speed ratio.'],
  ['Piston','Show how a piston turns a crank in 30 seconds. Zoom into the pin and label each part. Vertical for X.'],
  ['Spring','Make a 15-second spring assembly breakdown. Separate the seats and highlight the coil. Wide for YouTube.'],
  ['My footage','Cut my footage into a 30-second highlights reel. Use my narration, skip pauses and make YouTube and X versions.']
]
export const subjects={gear:'Gear transmission',crank:'Slider–crank',spring:'Spring guide',media:'My footage'}
const copy={
  gear:[
    'How do two gears change speed?', 'The red pinion has 16 teeth.', 'Its teeth push the larger gear.',
    'The output gear has 32 teeth.', 'A tooth on one gear pushes a tooth on the other.', 'Watch the two shafts turn in opposite directions.',
    'Separate the gears along their shafts.', 'The shaft centres stay in place.', 'Bring the teeth back into mesh.',
    'The pinion turns twice.', 'The output makes one turn.', '16 to 32 teeth. A 2:1 reduction.'
  ],
  crank:['How does a piston turn a shaft?', 'Watch the piston slide.', 'The wrist pin lets the rod pivot.',
    'The rod connects the piston to the crank.', 'The crank pin moves in a circle.', 'Its offset sets the stroke.',
    'Separate the linkage to see the joints.', 'Follow the two pivot points.', 'Bring the joints back together.',
    'The piston reaches one end.', 'Half a turn takes it to the other.', 'One revolution. Two strokes.'],
  spring:['What keeps a spring in line?', 'Look inside the coil.', 'The centre rod guides the spring.',
    'Two seats locate the ends.', 'The wire follows a helix.', 'The gap leaves room for travel.',
    'Separate the seats along the rod.', 'The guide runs through the centre.', 'Bring the assembly back together.',
    'The seats transmit the load.', 'The spring resists compression.', 'One coil. Two seats. A straight guide.']
}
const names={gear:'Gear pair',spring:'Spring guide',crank:'Slider–crank'}
// A small multinomial classifier for the three illustrated mechanisms.
// Training is deterministic, inline and independent of project data.
const training={
  gear:'gear gears gearwheel gearbox transmission pinion reducer meshing toothed teeth ratio speed reduction gearbox gearing',
  crank:'crank crankshaft piston piston engine connecting rod rotary reciprocating linkage stroke slider combustion wrist crank',
  spring:'coil coils spring springs helix helical suspension compression shock absorber elastic winding spring'
}
const words=t=>t.toLowerCase().match(/[a-z]+/g)||[]
function classify(text){
  const tokens=words(text), docs=Object.entries(training).map(([id,s])=>[id,words(s)])
  const vocab=new Set(docs.flatMap(d=>d[1])), known=tokens.filter(w=>vocab.has(w))
  if(!known.length)return 'media'
  const scored=docs.map(([id,doc])=>[id,known.reduce((s,w)=>s+Math.log((doc.filter(x=>x===w).length+1)/(doc.length+vocab.size)),0)])
  return scored.sort((a,b)=>b[1]-a[1])[0][0]
}
// Supported dimension phrases are deliberately narrow. A gear tooth count
// controls geometry, pitch spacing, motion, and the lesson's numeric claims.
export function dimensions(text){
  const counts=[...text.matchAll(/\b(\d{1,3})[ -]*(?:tooth|teeth|T\b)/gi)].map(m=>+m[1])
  const pair=text.match(/\b(\d{1,3})\s*(?:and|to|&|\/)\s*(\d{1,3})[ -]*(?:teeth|tooth|T\b)/i)
  if(pair&&counts.length<2)counts.splice(0,counts.length,+pair[1],+pair[2])
  const ratio=text.match(/\b([2-6])\s*:\s*1\b/)
  const gears=counts.length>=2?counts.slice(0,2):ratio?[16,16*Number(ratio[1])]:[16,32]
  const turns=Number(text.match(/\b(\d+)[ -]*(?:turns?|coils?)\b/i)?.[1]||8)
  return {gears,turns}
}
export function intent(text){
  const n=text.match(/\b(\d+(?:\.\d+)?)[ -]*(s(?:ec(?:ond)?s?)?|m(?:in(?:ute)?s?)?)\b/i)
  const tall=/\b(vertical|portrait|shorts|reels?|9:16|X|twitter|tiktok)\b/i.test(text)
  const wide=/\b(wide|landscape|16:9|youtube(?! shorts\b))\b/i.test(text)
  const subject=/\b(?:no|without|skip) (?:any )?(?:3d|animation|models?)\b|footage only/i.test(text)?'media':classify(text)
  return {...dimensions(text),subject,seconds:n?clamp(Math.round(+n[1]*(/^m/i.test(n[2])?60:1)),3,180):null,
    format:tall&&wide||/\bboth (?:formats|versions|ratios|orientations)\b/i.test(text)?'both':tall?'tall':wide?'wide':null,
    trim:!/\b(do not|don['’]t|never|keep|preserve|leave)\b.{0,28}\b(pauses?|silences?|gaps?)\b/i.test(text)&&/\b(trim|cut|remove|skip|delete|shorten)\b.{0,24}\b(pauses?|silences?|gaps?)\b/i.test(text),
    explode:!/\b(no|without|skip) (an? )?(explod\w*|separation)\b/i.test(text),
    mode:/speech|talk|voice|interview|narrat/i.test(text)?1:/action|moving|fast|highlight|motion/i.test(text)?2:/zoom|detail|clos[e-]/i.test(text)?3:0,
    fixed:/static camera|fixed camera|no camera (movement|motion)/i.test(text),
    zoom:!/no zoom|static camera|fixed camera|no camera (movement|motion)/i.test(text),
    keywords:(text.match(/(?:highlight|emphasize)\s+(?:the\s+)?["“]?([\w :/-]{2,40})/i)?.[1]||'').split(/\s+and\s+/i)[0].trim()}
}
export function assembly(which,seconds=0,{gears=[16,32],turns=8}={}){
  if(which==='crank')return null
  if(which==='spring'){
    const d=preset('coil')
    if(turns<1||turns>18)throw Error('Use 1 to 18 turns for this spring guide.')
    d.parts[1].turns=turns
    d.parts[1].spread=6;d.parts[2].spread=-25;d.parts[3].spread=25
    return d
  }
  // Equal tooth spacing on the pitch circles. Teeth are schematic.
  const parts=[]
  if(gears.some(t=>!Number.isInteger(t)||t<12||t>96))throw Error('Choose 12 to 96 teeth on each gear.')
  for(const [i,teeth] of gears.entries()){
    const x=i?gears[0]*1.5:-gears[1]*1.5,spin=i?-.25*gears[0]/gears[1]:.25,spread=i?19:-19
    const prefix=i?'Output':'Pinion',color=i?'#adc5d7':'#f4462e'
    const phase=(seconds*spin*360)%360
    const shared={x,spin,spread}
    parts.push(part('gear',{...shared,name:prefix+' · '+teeth+' teeth',teeth,r:teeth*1.5-2.3,tooth:4.45,bore:7,depth:13,bevel:.6,color,rz:phase+(i?(teeth%2?-.375:.125):-.375)*360/teeth}))
    const radius=teeth*1.5
    parts.push(part('cylinder',{...shared,name:prefix+' face',depth:13.5,bore:0,r:radius*.77,color:i?'#43566e':'#8f2113',bevel:1}))
    for(let j=0;j<3;j++)parts.push(part('box',{...shared,name:prefix+' rib '+(j+1),width:radius*1.57,height:radius*.145,depth:14,rz:phase+j*60,color}))
    parts.push(part('tube',{...shared,name:prefix+' hub',depth:19,bore:6,r:11,color,bevel:1.3}))
    parts.push(part('cylinder',{name:prefix+' shaft',x,spin,r:6,depth:54,bevel:.5,color:'#8c95a0'}))
    parts.push(part('cylinder',{name:prefix+' cap',x,spin,rz:phase,sides:6,r:4,z:27,depth:1,bevel:0,color:'#f4d389'}))
  }
  return {name:gears.join('T / ')+'T gears',parts}
}
export function audioPlan(src,analysis,trim,limit){
  if(!src?.audio)return []
  const length=Math.min(src.len,Math.round(src.audio.duration*FPS))
  const segments=trim?analysis?.speech||[]:[]
  const ranges=[]
  for(const [a,b] of segments){
    const u=clamp(Math.floor(a)-5,0,length),v=clamp(Math.ceil(b)+6,0,length)
    if(v<=u)continue
    if(ranges.length&&u-ranges.at(-1)[1]<8)ranges.at(-1)[1]=Math.max(ranges.at(-1)[1],v)
    else ranges.push([u,v])
  }
  if(!ranges.length)ranges.push([0,length])
  let at=0
  const result=[]
  for(const [off,to] of ranges){
    const len=Math.min(limit-at,to-off)
    if(len<=0)break
    const clock=src.take?{take:src.take,takeOffset:src.takeOffset,sync:src.sync}:{}
    result.push(make('audio',src.name,at,len,{off,max:src.len,src:src.id,...clock}))
    at+=len
  }
  return result
}
const trimLine=t=>t.trim().replace(/\s+/g,' ').slice(0,128)
export function draft(config,sources,analysis){
  const {subject,seconds,script='',brief}=config
  const shots=sources.filter(a=>a.kind!=='audio')
  if(!shots.length&&subject==='media')throw Error('Add a video, image, OBJ or STEP model, or choose a supported 3D subject.')
  const count=Math.max(1,Math.min(12,Math.ceil(seconds/5)))
  if(script.split(/\n/).some(line=>line.trim().length>128))throw Error('Shorten each script line to 128 characters or fewer.')
  const scriptLines=script.split(/\n+/).map(trimLine).filter(Boolean)
  if(scriptLines.length>Math.min(24,seconds))throw Error('Give each script line at least one second. Use up to 24 lines.')
  const n=scriptLines.length||count
  const timeline=[],seen=new Map()
  const lines=copy[subject]?.slice()
  if(subject==='gear'&&config.gears){
    const [a,b]=config.gears
    const gcd=(m,n)=>n?gcd(n,m%n):m
    const d=gcd(a,b)
    lines[0]=a===b?'What changes when equal gears mesh?':lines[0]
    lines[1]='The red pinion has '+a+' teeth.'
    lines[3]='The output gear has '+b+' teeth.'
    lines[9]='Input speed × '+a+' ÷ '+b+'.'
    lines[10]='The output turns at '+Number((a/b).toFixed(3))+'× input speed.'
    lines[11]=a+' to '+b+' teeth. '+(b/d)+':'+(a/d)+(b>a?' reduction.':b<a?' speed increase.':' speed ratio.')
  }
  const candidates=shots.flatMap(a=>(analysis.find(r=>r.id===a.id)?.windows?.length?analysis.find(r=>r.id===a.id).windows:[{start:0,score:0}]).map(w=>({...w,id:a.id})))
  const topic=trimLine(brief.split(/[.?!\n]/)[0].replace(/^(?:please )?(?:create|make|give me|edit|cut)\b.*?\b(?:of|showing|about|explaining)\s+/i,'')).slice(0,65)
  for(let i=0;i<n;i++){
    const j=n===1?0:Math.round(11*i/(n-1))
    let visual=subject,off=0,focus=[.5,.5]
    const motion=config.fixed?'still':config.explode&&(j>=6&&j<=8||n<=4&&i===Math.floor(n/2))?'explode':config.zoom&&[2,3,5,9,10].includes(j)?'zoom':'orbit'
    const len=Math.round((i+1)*seconds*FPS/n)-Math.round(i*seconds*FPS/n)
    if(shots.length&&(subject==='media'||i===0&&n>1||i===n-1&&n>3||i%4===1&&n>4&&motion!=='explode')){
      const rank=w=>{
        const prev=seen.get(w.id)||[]
        const overlap=prev.some(([a,b])=>w.start<b&&w.start+len>a)
        return w.score-(prev.length?150:0)-prev.length*30-(overlap?1500:0)
      }
      const best=candidates.slice().sort((a,b)=>rank(b)-rank(a))[0]
      visual=best.id
      const a=shots.find(a=>a.id===visual)
      off=a.kind==='video'?clamp(best.start,0,Math.max(0,a.len-len)):0
      seen.set(visual,[...seen.get(visual)||[],[off,off+len]])
      focus=[best.focusX??.5,best.focusY??.5]
    }
    const isFile=visual!==subject||subject==='media'
    const label=shots.find(a=>a.id===visual)?.name.replace(/\.[^.]+$/,'')
    const line=scriptLines[i]??lines?.[j]??(i===0&&topic&&!/my footage|highlights reel/i.test(topic)?topic:label||'')
    const key=config.keywords&&line.toLowerCase().includes(config.keywords.toLowerCase())?config.keywords:
      line.match(/\b(\d+:\d+|\d+ teeth|pinion|crank|piston|rod|coil|spring|shaft|teeth|gear|load|turns?|gears|speed|reduction)\b/i)?.[0]||''
    timeline.push({visual,off,len,focus,motion:isFile?(config.zoom?'zoom':'still'):motion,line,key})
  }
  return timeline
}
export function durationOf(scenes){return scenes.reduce((sum,s)=>sum+s.len,0)}
export function frameProject(config,scenes,assets,audio=[],cues=[]){
  const p=project(false),length=durationOf(scenes)
  if(!scenes.length||length>180*FPS||scenes.some(s=>!Number.isInteger(s.len)||s.len<1))throw Error('Use up to 180 seconds of valid scenes.')
  p.name=(config.title||subjects[config.subject]||'First cut').slice(0,65)
  p.tall=config.format==='tall';p.delivery=config.format
  p.director={brief:config.brief,format:config.format}
  const [labels,,picture,voice]=p.tracks
  picture.name='Scenes';labels.name=cues.length?'Scene titles':'Captions'
  let start=0
  for(const [i,s] of scenes.entries()){
    const a=assets.find(a=>a.id===s.visual)
    if(!a&&!names[s.visual])throw Error('A scene needs a source.')
    if(a&&['video','image'].includes(a.kind)){
      // Follow linked sound through each cut. Otherwise use the suggested
      // in-point, repeating a short source only when the shot needs it.
      let at=start
      while(at<start+s.len){
        const linked=audio.find(c=>(c.src===a.id||a.take&&a.take===c.take)&&at>=c.start&&at<end(c))
        const syncAt=linked?linked.off+at-linked.start+(linked.takeOffset||0)-(a.takeOffset||0):0
        const off=linked?clamp(syncAt,0,a.len-1):a.kind==='image'?0:clamp(at===start?s.off:0,0,a.len-1)
        const len=Math.min(start+s.len-at,linked?end(linked)-at:Infinity,linked&&syncAt<0?1:Infinity,a.kind==='image'?Infinity:a.len-off)
        if(len<1)throw Error('Invalid source duration.')
        const far=s.motion==='zoom'?1.13:1
        picture.clips.push(make(a.kind,a.name,at,len,{src:a.id,off,fit:'cover',focus:s.focus,volume:0,
          max:a.kind==='video'?a.len:108000,keys:[{at:off,scale:1},{at:off+len-1,scale:far}]}))
        at+=len
      }
    }else{
      const explode=s.motion==='explode',zoom=s.motion==='zoom',still=s.motion==='still'
      const design=a?null:assembly(s.visual,start/FPS,config)
      const base={...modelDefaults,backdrop:'studio',...(a?{src:a.id}:design?{design}:{}),speed:a||design?0:.32}
      if(still&&design)for(const part of design.parts)part.spin=0
      if(still)base.speed=0
      const dir=i%2===0?1:-1,unit=s.visual==='gear'?1.16:1
      const from={at:0,orbit:still?0:-dir*24,tilt:10,zoom:unit,explode:0}
      const to={...from,at:s.len-1,orbit:still?0:dir*(explode?45:26),tilt:still?10:-8,zoom:unit*(zoom?1.23:1.02)}
      if(still)to.zoom=from.zoom
      const keys=explode&&s.len>2?[from,{...to,at:Math.floor(s.len*.55),explode:1,orbit:dir*42},to]:[from,to]
      if(s.visual==='spring')for(const key of keys){key.orbit+=84;key.tilt+=5}
      picture.clips.push(make('model',a?.name||names[s.visual],start,s.len,{...base,keys}))
    }
    if(config.labels&&s.line.trim())labels.clips.push(make('text',s.line.trim(),start,s.len,
      {size:cues.length?36:51,highlight:s.key,color:'#ff6449',y:cues.length?-37:34}))
    start+=s.len
  }
  voice.clips=audio.filter(c=>c.start<length).map(c=>({...c,len:Math.min(c.len,length-c.start)}))
  if(cues.length){
    const subtitles=lane('Transcript','text')
    for(const c of cues)if(c.text.trim()&&c.start<length)subtitles.clips.push(make('text',c.text.trim(),c.start,Math.min(c.len,length-c.start),{size:48,color:'#ff6449',y:34,highlight:config.keywords||''}))
    p.tracks.unshift(subtitles)
  }
  return p
}

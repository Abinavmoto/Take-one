import {project,make,modelDefaults,FPS,lane,cutRanges} from './edit.js'
import {preset,part} from './solid.js'

// A complete editable minute. The production check uses these same frames.
// Scene changes and cue timing are independent of monitor refresh rate.
export function designLesson(){
  const p=project(false)
  p.name='Anatomy of a drive gear'
  const gear=preset('drive')
  const solids=[
    {name:'Blank',parts:[part('cylinder',{r:53,depth:18,bevel:1})]},
    {name:'Turned ring',parts:[part('tube',{r:53,depth:18,bore:43})]},
    ...[1,2,3,4,5,6].map(n=>({name:gear.parts[n-1].name,parts:gear.parts.slice(0,n)})),
    ...[1,2,3,4].map(n=>({name:n===1?'Exploded assembly':'Drive gear',parts:gear.parts.map((item,i)=>({...item,z:item.z+(n===1?[-25,-8,5,30,24,24][i]:0)}))}))
  ]
  const cues=[
    ['Start with a round blank.','round blank','Stock   /   106 mm diameter'],
    ['Open the centre to form a ring.','ring','Bore   /   86 mm diameter'],
    ['Repeat the tooth profile 28 times.','28 times','Pattern   /   12.86° spacing'],
    ['The web links the rim to the hub.','web','Web   /   8 mm thick'],
    ['The hub supports the shaft.','hub','Hub   /   40 mm diameter'],
    ['A sleeve fits inside the hub.','sleeve','Sleeve   /   14 mm bore'],
    ['Place one fastener, then repeat it.','repeat','Circular array   /   8 positions'],
    ['Space the fasteners 45° apart.','45°','Pitch circle   /   64 mm diameter'],
    ['Separate the parts along the shaft.','Separate','Assembly   /   Exploded view'],
    ['Bring the parts back together.','together','Assembly   /   Front view'],
    ['Orbit the camera to check the fit.','Orbit','Inspection   /   Side view'],
    ['Six editable groups. One drive gear.','drive gear','Take One   /   Blood 3D']
  ]
  const labels=lane('Dimensions','text')
  p.tracks.unshift(labels)
  solids.forEach((design,i)=>{
    const start=i*5*FPS,len=5*FPS
    const [title,accent,detail]=cues[i]
    p.tracks[1].clips.push(make('text',title,start,len,{size:52,y:38,highlight:accent,color:'#ff6754'}))
    labels.clips.push(make('text',String(i+1).padStart(2,'0')+'    '+detail,start,len,{size:30,y:-40,highlight:detail.split('   ')[0],color:'#ff8e7c'}))
    const angle=i===8?65:i===10?0:-26,to=i===8?44:i===10?77:24
    const tilt=i===8?14:9
    p.tracks[3].clips.push(make('model',design.name,start,len,{...modelDefaults,backdrop:'studio',design,speed:0,orbit:angle,tilt,keys:[
      {at:0,orbit:angle,tilt,zoom:1.01},{at:len-1,orbit:to,tilt:i===8?-4:-10,zoom:i===8?1.12:1.15}
    ]}))
  })
  return p
}

// Keep the timing fixture separate from the user's project and autosave.
export function benchmarkScene(seconds=60){
  const p=designLesson()
  if(seconds!==60)cutRanges(p,[[0,seconds*FPS]])
  const audio=new AudioBuffer({length:1600,sampleRate:48000,numberOfChannels:2})
  for(let k=0;k<2;k++){
    const samples=audio.getChannelData(k)
    for(let i=0;i<192;i++)samples[i]=.085*Math.cos(.13*i)*Math.exp(-i/37)
  }
  const signals=lane('Sync reference','audio')
  for(let i=0;i<seconds;i+=5)signals.clips.push(make('audio','Sync',i*FPS,1,{src:'marker',max:1}))
  p.tracks.push(signals)
  return {p,audioSources:new Map([['marker',{audio}]])}
}

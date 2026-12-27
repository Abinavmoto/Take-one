import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {intent, assembly, draft, audioPlan, durationOf, frameProject, examples} from '../../docs/studio/director-plan.js'
import {openSolids, meshFor} from '../../docs/studio/solid.js'
import {localModel, suggest} from '../../docs/studio/director-ai.js'
import {FPS, duration, active, source, end} from '../../docs/studio/edit.js'

const plan = brief => ({brief, labels:true, ...intent(brief)})
const asset = {kind:'video', id:'camera', name:'Take 1.mp4', len:240, audio:{duration:7}}
const speech = [[10.2,40.3],[57,65.8],[130,162]]
const fixture = (len, visual='camera') => ({visual, len, off:7, motion:'zoom', focus:[.25,.72], line:'Inspect gear', key:'gear'})
const clips = (p,name) => p.tracks.find(t=>t.name===name).clips
const intervals = parts => parts.map(c=>[c.start,c.off,c.len])

test('Example briefs infer subject, duration, platforms and pause removal', () => {
  const parsed=examples.map(([,text])=>intent(text))
  assert.deepEqual(parsed.slice(0,4).map(x=>[x.subject,x.seconds,x.format,x.trim]), [
    ['gear',60,'both',false],['crank',30,'tall',false],
    ['spring',15,'wide',false],['media',30,'both',true]
  ])
  assert.equal(intent('Make a 1.5 minute film on a gear reducer').seconds,90)
  assert.equal(intent('A 300 second coil animation').seconds,180)
  assert.equal(intent('Show a bearing for 1s').seconds,3)
  assert.equal(intent('Gearbox, footage only, no zoom').subject,'media')
  assert.equal(intent('Inspect my motor drive').subject,'media')
  const info=intent('Zoom into a pinion without separation. Highlight the shaft.')
  assert.equal(info.keywords,'shaft')
  assert.equal(info.explode,false)
})

test('Timelines cover the requested frame count exactly at odd and common durations', () => {
  for(const subject of ['gear','spring','crank']) for(const seconds of [3,7,15,29,31,60,97,180]){
    const config={...plan('Gearbox for X'),subject,seconds}
    const shots=draft(config,[],[])
    const p=frameProject(config,shots,[])
    assert.equal(durationOf(shots),FPS*seconds)
    assert.equal(duration(p),FPS*seconds)
    assert.equal(p.tall,true)
    assert.equal(p.delivery,'tall')
    assert.equal(clips(p,'Captions').length,shots.length)
    let cursor=0
    for(const c of clips(p,'Scenes')){
      assert.equal(c.start,cursor)
      assert.equal(c.kind,'model')
      assert.ok(c.len>0)
      assert.equal(c.keys[0].at,0)
      assert.equal(c.keys.at(-1).at,c.len-1)
      cursor=end(c)
    }
    assert.equal(cursor,seconds*FPS)
  }
})

test('Manual script sets scene order, lengths, wording and highlighted keywords', () => {
  const config={...plan('7 seconds of gears. Highlight the shaft.'),script:'Pinion\n\n  Inspect   the shaft.\nOutput'}
  const shots=draft(config,[],[])
  assert.deepEqual(shots.map(s=>s.line),['Pinion','Inspect the shaft.','Output'])
  assert.equal(shots[1].key,'shaft')
  assert.equal(durationOf(shots),210)
  assert.throws(()=>draft({...config,script:'Example\n'.repeat(8)},[],[]))
  assert.throws(()=>draft(plan('Footage only, 10 seconds'),[],[]))
  assert.throws(()=>frameProject(config,[],[]))
  assert.throws(()=>frameProject(config,[fixture(0)],[asset]))
  assert.throws(()=>frameProject(config,[fixture(FPS*180+1)],[asset]))
  assert.throws(()=>frameProject(config,[fixture(5,'missing')],[asset]))
})

test('Shot ranking uses the highest score first and avoids repeating overlapping source ranges', () => {
  const config=plan('10 seconds of footage only. No zoom.')
  const take={...asset,len:350}
  const shots=draft(config,[take],[{id:take.id, windows:[
    {start:0,score:650},{start:195,score:950,focusX:.22,focusY:.71},{start:199,score:970,focusX:.82,focusY:.64}
  ]}])
  assert.deepEqual(shots.map(s=>s.off),[199,0])
  assert.deepEqual(shots[0].focus,[.82,.64])
  assert.ok(shots.every(s=>s.motion==='still'))
})

test('Audio respects decoded length and preserves silence without trusted speech ranges', () => {
  assert.deepEqual(audioPlan(null,{},true,180),[])
  assert.deepEqual(intervals(audioPlan(asset,{speech},false,300)),[[0,0,210]])
  assert.deepEqual(intervals(audioPlan(asset,{speech:[]},true,300)),[[0,0,210]])
  assert.deepEqual(intervals(audioPlan(asset,undefined,true,98)),[[0,0,98]])
  assert.deepEqual(intervals(audioPlan({...asset,len:133},undefined,false,500)),[[0,0,133]])
})

test('Pause cuts retain breath padding, merge small gaps and respect the output cap', () => {
  const pieces=audioPlan(asset,{speech},true,88)
  assert.deepEqual(intervals(pieces),[[0,5,67],[67,125,21]])
  assert.ok(pieces.every(c=>c.kind==='audio' && c.src===asset.id && c.off+c.len<=asset.len))
  assert.deepEqual(intervals(audioPlan(asset,{speech:[[0,5],[198,230]]},true,600)),[[0,0,11],[11,193,17]])
})

test('Linked footage follows the exact source audio frame through a cut inside a scene', () => {
  const audio=audioPlan(asset,{speech},true,180)
  const before=structuredClone(audio)
  const p=frameProject(plan('Footage only for YouTube and X'),[fixture(43),fixture(57)],[asset],audio,[
    {start:14,len:10,text:'Pinion'},{start:97,len:11,text:'Shaft'},{start:101,len:3,text:'Outside'}
  ])
  assert.equal(p.delivery,'both')
  assert.equal(duration(p),100)
  assert.deepEqual(intervals(clips(p,'Transcript')),[[14,0,10],[97,0,3]])
  assert.deepEqual(intervals(clips(p,'Voice')),[[0,5,67],[67,125,33]])
  assert.deepEqual(audio,before)
  for(let f=0;f<100;f++){
    const video=clips(p,'Scenes').find(c=>active(c,f))
    const voice=clips(p,'Voice').find(c=>active(c,f))
    assert.equal(video.volume,0)
    assert.equal(video.src,voice.src)
    assert.equal(source(video,f),source(voice,f))
  }
})

test('Short B-roll loops without shifting separate narration or reading beyond EOF', () => {
  const sound=audioPlan({...asset,kind:'audio',id:'mic'},{},false,140)
  const p=frameProject(plan('My footage only'),[fixture(112)],[{...asset,len:34}],sound)
  assert.deepEqual(intervals(clips(p,'Scenes')),[[0,7,27],[27,0,34],[61,0,34],[95,0,17]])
  assert.deepEqual(intervals(clips(p,'Voice')),[[0,0,112]])
  assert.ok(clips(p,'Scenes').every(c=>c.off+c.len<=34 && c.volume===0))
})

test('Both assemblies generate finite indexed Blood geometry and obey the transmission ratio', async () => {
  await openSolids(await readFile(new URL('../../docs/studio/blood-form.wasm',import.meta.url)))
  const gear=assembly('gear'),spring=assembly('spring')
  for(const item of [gear,spring]){
    const mesh=meshFor(item)
    assert.ok(mesh.vertices.length>0 && mesh.vertices.every(Number.isFinite))
    assert.ok(mesh.indices.length>0 && mesh.indices.every(i=>i>=0 && i<mesh.vertices.length/3))
    assert.equal(mesh.materials.length,mesh.indices.length/3)
  }
  const [drive,output]=gear.parts.filter(p=>p.kind==='gear')
  assert.deepEqual([drive.teeth,output.teeth],[16,32])
  assert.ok(drive.spin>0 && output.spin<0)
  assert.equal(drive.teeth*drive.spin+output.teeth*output.spin,0)
  assert.ok(drive.spread*output.spread<0)
  assert.equal(spring.parts.filter(p=>p.kind==='spring').length,1)
  assert.equal(spring.parts.filter(p=>p.kind==='tube').length,2)
})

test('Still and exploded shots have independent designs and animation keys', () => {
  const p=frameProject(plan('A gearbox'),['still','explode'].map(motion=>({...fixture(90,'gear'),motion})),[])
  const [a,b]=clips(p,'Scenes')
  assert.ok(a.design.parts.every(p=>!p.spin))
  assert.ok(b.design.parts.some(p=>p.spin))
  assert.deepEqual(b.keys.map(k=>k.explode),[0,1,0])
  a.design.parts[0].teeth=19
  assert.equal(b.design.parts[0].teeth,16)
})

// Browser API contract checks only. No network, download or real inference.
function browserModel(t, availability, respond) {
  const before=Object.getOwnPropertyDescriptor(globalThis,'LanguageModel')
  const log={created:0,destroyed:0,requests:[]}
  Object.defineProperty(globalThis,'LanguageModel',{configurable:true,value:{
    availability,
    async create(options){
      log.created++
      log.options=options
      return {
        async prompt(messages,settings){
          log.requests.push({messages,settings})
          return respond()
        },
        destroy(){log.destroyed++}
      }
    }
  }})
  t.after(()=>{
    if(before) Object.defineProperty(globalThis,'LanguageModel',before)
    else delete globalThis.LanguageModel
  })
  return log
}
const responseRow={caption:'Check the shaft.',highlight:'shaft',movement:'zoom',sample:0}
const sampleAnalysis=[{id:'alternate',windows:[{start:42,focusX:.31,focusY:.64,thumb:{frame:1}}]}]

test('Browser AI stub never starts a download for an unavailable model', async t=>{
  const log=browserModel(t,async()=>'downloadable',()=>assert.fail('unexpected model invocation'))
  assert.equal(await localModel(),false)
  await assert.rejects(suggest([fixture(90)],plan('Gears'),sampleAnalysis,[]),/installed/)
  assert.equal(log.created,0)
})

test('Text-only AI stub respects format constraints and cannot substitute images', async t=>{
  const log=browserModel(t,async o=>o.expectedInputs.some(i=>i.type==='image')?'unavailable':'available',
    ()=>JSON.stringify({shots:[{...responseRow,highlight:'absent',sample:1}]}))
  const {signal}=new AbortController()
  const sourceShot=fixture(99)
  const out=await suggest([sourceShot],plan('No zoom for my footage'),sampleAnalysis,[{text:'Inspect the drivetrain.'}],signal)
  assert.equal(out.images,false)
  assert.deepEqual(out.scenes[0],{...sourceShot,motion:'still',key:'',line:responseRow.caption})
  assert.deepEqual(sourceShot,fixture(99))
  assert.equal(log.options.signal,signal)
  const [{messages,settings}]=log.requests
  assert.equal(settings.signal,signal)
  assert.deepEqual(settings.responseConstraint.required,['shots'])
  assert.equal(messages[0].content.length,1)
  assert.match(messages[0].content[0].value,/Inspect the drivetrain/)
  assert.equal(log.destroyed,1)
})

test('Image-aware AI stub may choose a sampled source only for a footage scene', async t=>{
  const log=browserModel(t,async()=>'available',()=>JSON.stringify({shots:[
    {...responseRow,sample:1,movement:'orbit'}, {...responseRow,sample:1,movement:'explode'}
  ]}))
  const shots=[fixture(100),fixture(65,'gear')]
  const out=await suggest(shots,plan('Gearbox without separation'),sampleAnalysis,[])
  assert.equal(out.images,true)
  assert.equal(log.requests[0].messages[0].content.filter(item=>item.type==='image').length,1)
  const [file,gear]=out.scenes
  assert.equal(file.visual,'alternate')
  assert.equal(file.off,42)
  assert.deepEqual(file.focus,[.31,.64])
  assert.ok(['still','zoom'].includes(file.motion))
  assert.equal(file.key,'shaft')
  assert.equal(gear.visual,'gear')
  assert.equal(gear.motion,'still')
  assert.equal(durationOf(out.scenes),durationOf(shots))
  assert.equal(log.destroyed,1)
})

test('Malformed, incomplete and cancelled AI responses close their sessions and preserve the draft', async t=>{
  const responses=['{','{"shots":[]}',JSON.stringify({shots:[{...responseRow,movement:'launch'}]})]
  const log=browserModel(t,async()=>'available',()=>{
    if(!responses.length)throw new DOMException('Stopped','AbortError')
    return responses.shift()
  })
  const original=[fixture(75)]
  for(let i=0;i<4;i++){
    await assert.rejects(suggest(original,plan('My footage'),[],[]))
    assert.equal(log.destroyed,i+1)
    assert.deepEqual(original,[fixture(75)])
  }
})

test('Dimensions in a brief control gear spacing, angular speeds, captions and spring turns',()=>{
  const opts=intent('Use 18 and 54 teeth on a 20 second gearbox video')
  assert.deepEqual(opts.gears,[18,54])
  const pair=assembly('gear',1,opts).parts.filter(p=>p.kind==='gear')
  assert.deepEqual(pair.map(p=>p.teeth),[18,54])
  assert.equal(pair[1].x-pair[0].x,108)
  assert.equal(pair[0].spin*pair[0].teeth+pair[1].spin*pair[1].teeth,0)
  assert.match(draft({...opts,brief:'gear'},[],[]).at(-1).line,/3:1/)
  assert.deepEqual(intent('4:1 reduction').gears,[16,64])
  assert.equal(assembly('spring',0,intent('Show a 12-turn spring')).parts[1].turns,12)
  assert.throws(()=>assembly('gear',0,intent('A gear pair with 8 teeth and 42 teeth')))
})
test('Ordinary language does not accidentally request cuts or another format',()=>{
  const x=intent("Make a short video about both gears. Don't remove pauses.")
  assert.equal(x.trim,false);assert.equal(x.format,null)
  assert.equal(intent('YouTube Shorts').format,'tall')
  const p=plan('Gearbox explainer, fixed camera')
  assert.ok(draft(p,[],[]).every(s=>s.motion==='still'))
})
test('Separate camera and mic from one take retain the capture offset after a pause cut',()=>{
  const voice=audioPlan({...asset,id:'mic',take:'session-A',takeOffset:0},{speech},true,100)
  const camera={...asset,take:'session-A',takeOffset:3}
  const p=frameProject(plan('Footage only'),[fixture(100)],[camera],voice)
  for(let f=0;f<100;f++){
    const v=clips(p,'Scenes').find(c=>active(c,f))
    const a=clips(p,'Voice').find(c=>active(c,f))
    assert.equal(source(v,f)+3,source(a,f))
  }
})

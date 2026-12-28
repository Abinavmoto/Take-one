import {media,canUseAudio,trackLevels,updateLiveMix} from './media.js'
import {refreshWaves} from './timeline.js'

export function mixerInspector(api){
  const {p}=api,root=document.getElementById('properties')
  const tracks=p.tracks.filter(t=>t.clips.some(c=>canUseAudio(p,c)))
  delete root.dataset.id
  root.innerHTML='<div id="trackMixer"><div class="group"><h3>Track mixer</h3><p class="tip"></p></div></div>'
  const mixer=root.firstElementChild
  mixer.querySelector('.tip').textContent=tracks.length?
    'Gain, mute and solo affect playback and export. Solo more than one track to hear them together.':
    'Add audio or a video with sound to the timeline to mix tracks.'
  const strips=[]
  function refresh(){
    const levels=trackLevels(p)
    for(const {track,el,slider,mute,solo,reset} of strips){
      const db=20*Math.log10(track.gain??1)
      slider.value=db
      const label=(db>0?'+':'')+db.toFixed(1)+' dB'
      el.querySelector('output').value=label
      slider.setAttribute('aria-valuetext',label)
      mute.setAttribute('aria-pressed',!!track.muted)
      solo.setAttribute('aria-pressed',!!track.solo)
      reset.disabled=db===0
      el.classList.toggle('quiet',!levels.get(track))
    }
  }
  // Muted interview ranges may be deliberately unloaded, including after
  // reopening a draft. Pause for a fresh bounded read on the next play.
  function needsRange(){
    return tracks.some(t=>t.clips.some(c=>{
      const a=media.get(c.src),s=a?.interviewAudio
      return a?.rangeAudio&&(!s||s.start>c.off||s.end<c.off+c.len)
    }))
  }
  if(needsRange())mixer.querySelector('.tip').textContent+=' Press Play to load the active interview waveform.'
  function change(fn,toggle=false){
    if(toggle&&needsRange())return api.commit(fn)
    api.snapshot();fn()
    updateLiveMix(p);refresh()
    if(toggle)api.timeline()
    else refreshWaves(p)
    api.redraw()
  }
  for(const track of tracks){
    const el=document.createElement('section')
    el.className='group mixerStrip'
    el.innerHTML='<div class="row"><strong></strong><output class="mono"></output></div>'+
      '<input type="range" min="-48" max="6" step="0.5">'+
      '<div class="mixScale" aria-hidden="true"><span>−48</span><span>0</span><span>+6</span></div>'+
      '<div class="row"><button>Mute</button><button>Solo</button><button>Reset</button></div>'
    el.querySelector('strong').textContent=track.name
    const slider=el.querySelector('input'),[mute,solo,reset]=el.querySelectorAll('button')
    slider.setAttribute('aria-label',track.name+' gain in dB')
    mute.setAttribute('aria-label','Mute '+track.name)
    solo.setAttribute('aria-label','Solo '+track.name)
    reset.setAttribute('aria-label','Reset '+track.name+' gain')
    let dragging=false
    slider.oninput=()=>{
      if(!dragging)api.snapshot()
      dragging=true
      track.gain=10**(slider.valueAsNumber/20)
      updateLiveMix(p);refresh();refreshWaves(p);api.redraw()
    }
    slider.onchange=slider.onblur=()=>dragging=false
    reset.onclick=()=>change(()=>track.gain=1)
    mute.onclick=()=>change(()=>{track.muted=!track.muted;if(track.muted)track.solo=false},true)
    solo.onclick=()=>change(()=>{track.solo=!track.solo;if(track.solo)track.muted=false},true)
    strips.push({track,el,slider,mute,solo,reset})
    mixer.append(el)
  }
  refresh()
}

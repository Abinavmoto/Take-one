'use strict';
const $ = selector => document.querySelector(selector);
const all = selector => document.querySelectorAll(selector);
function choose(group, active) {
  for (const item of group) item.setAttribute('aria-pressed', item === active);
}

// The two setup methods share one copy control.
const methods = all('[data-method]');
function selectMethod(active) {
  choose(methods, active);
  for (const item of methods) document.getElementById(item.dataset.method).hidden = item !== active;
  const copy = $('#start [data-copy]');
  copy.dataset.copy = active.dataset.method;
  copy.textContent = 'copy';
}
for (const method of methods) method.onclick = () => selectMethod(method);
$('#show-terminal').onclick = () => selectMethod($('[data-method="terminal"]'));
for (const button of all('[data-copy]')) {
  let timer;
  button.onclick = async () => {
    const source = document.getElementById(button.dataset.copy);
    clearTimeout(timer);
    try {
      await navigator.clipboard.writeText(source.textContent);
      button.textContent = 'copied';
    } catch {
      window.getSelection().selectAllChildren(source);
      button.textContent = 'selected';
    }
    timer = setTimeout(() => button.textContent = 'copy', 2200);
  };
}

const views = {
  create: {
    params: 'create=1', alt: 'A video brief and 3D preview of two gears',
    line: ['Write a ', 'video brief', '. Choose a 3D example or add your own footage. Review the shots before opening the timeline.']
  },
  storyboard: {
    params: 'create=1', alt: 'Shot list with duration, camera motion, caption and highlight controls',
    line: ['Choose ', 'Build storyboard', ' to review the proposed edit. Move a shot, adjust the camera and preview both formats.']
  },
  design: {
    params: 'design=1', alt: 'Drive gear with a six-part hierarchy and editable dimensions',
    line: ['Build a ', 'drive gear', ' in millimetres. Change the teeth, separate the parts and add the assembly to your timeline.']
  },
  lesson: {
    params: 'lesson=gear&frame=1125', alt: 'Drive gear on a timeline with 12 scenes, measurements and highlighted captions',
    line: ['Explore a ', '60-second edit', '. If a project is saved, use File → Load 60 s gear example to replace it.']
  },
  wide: {
    params: 'frame=101', alt: 'Slider-crank scene, five tracks and the 3D inspector',
    line: ['Record a take, trim pauses and animate a ', '3D mechanism', '. Export a 1080p MP4 locally with Blood WebAssembly.']
  },
  tall: {
    params: 'frame=204&vertical=1&guides=1', alt: 'Piston and captions in a portrait frame with safe-area guides',
    line: ['Switch to ', '9:16', ' for a vertical cut. Check that the piston and subtitles fit inside the guides.']
  },
  text: {
    params: 'frame=30&library=0', alt: 'Crank scene with a highlighted verb and editable caption inspector',
    line: ['Change the ', 'highlight', ' in the inspector. Pick a color, adjust the text size and download the edited SRT.']
  }
};
const screenshots = all('[data-view]');
for (const button of screenshots) {
  button.onclick = () => {
    const id = button.dataset.view;
    const {params, alt, line} = views[id];
    choose(screenshots, button);
    const keyword = document.createElement('mark');
    keyword.textContent = line[1];
    $('#view-detail').replaceChildren(line[0], keyword, line[2]);
    $('#preview img').alt = alt;
    $('.expand').href = $('#preview img').src = 'docs/assets/'+id+'.webp';
    $('#launch').href = $('#preview').href = 'docs/studio/index.html?'+params;
    $('#preview').setAttribute('aria-label','Open '+button.textContent+' in the browser studio');
  };
}

// Render only on demand. The playhead uses the same 30 fps clock as the studio.
const scene = $('#motion-view'), seek = $('#seek'), play = $('#play');
const state = {
  cc:true, labels:true, zoom:true, size:35, color:'#ff4258',
  words:[['The crank','rotates.'],['The rod','transfers force.'],['The piston','slides.'],['One turn,','two strokes.']]
};
const names = ['Crank','Connecting rod','Piston','Stroke'];
const pad = n => String(n).padStart(2, '0');
let start, animation;
function draw(frame) {
  seek.value = frame;
  $('#time').value = '00:'+pad(Math.floor(frame/30))+'.'+pad(frame%30);
  seek.setAttribute('aria-valuetext', Math.floor(frame/30)+' seconds, frame '+frame%30);
  drawScene(scene, frame, false, state, names);
}
function stop() {
  cancelAnimationFrame(animation);
  animation = null;
  play.textContent = '▶ play';
  play.setAttribute('aria-label','Play animation');
}
function step(now) {
  const frame = Math.max(0, Math.floor((now-start)*.03));
  if (frame>=360) {
    draw(359);
    stop();
    return;
  }
  if (frame!==seek.valueAsNumber) draw(frame);
  animation = requestAnimationFrame(step);
}
play.onclick = () => {
  if (animation != null) return stop();
  const frame = seek.valueAsNumber === 359 ? 0 : seek.valueAsNumber;
  start = performance.now() - frame / .03;
  play.textContent = 'Ⅱ pause';
  play.setAttribute('aria-label','Pause animation');
  animation = requestAnimationFrame(step);
};
seek.oninput = () => { stop(); draw(seek.valueAsNumber); };
for (const button of all('[data-layer]')) {
  button.onclick = () => {
    const key = button.dataset.layer;
    state[key] = !state[key];
    button.setAttribute('aria-pressed',state[key]);
    if (key==='zoom' && animation == null && (seek.valueAsNumber<154 || seek.valueAsNumber>236)) {
      draw(204);
    } else draw(seek.valueAsNumber);
  };
}
draw(seek.valueAsNumber);
document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
if (window.IntersectionObserver) new IntersectionObserver(([view]) => {
  if (!view.isIntersecting && animation != null) stop();
}).observe(scene);

// A brief, optional clapper click. Sound is off until the visitor enables it.
const sound = $('#sound');
let audio;
sound.onclick = () => {
  const enabled = sound.getAttribute('aria-pressed') !== 'true';
  sound.setAttribute('aria-pressed',enabled);
  sound.title = (enabled ? 'Disable' : 'Enable')+' interface sounds';
};
document.addEventListener('click', event => {
  if (!event.target.closest('button') || sound.getAttribute('aria-pressed') !== 'true') return;
  if (!window.AudioContext) return;
  audio ??= new AudioContext();
  if (audio.state === 'suspended') audio.resume();
  const src = audio.createBufferSource();
  src.buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate*.023), audio.sampleRate);
  const data = src.buffer.getChannelData(0);
  for (let i=0; i<data.length; i++) data[i] = .075*(Math.random()*2-1)*Math.exp(-i*320/audio.sampleRate);
  src.connect(audio.destination);
  src.start();
});

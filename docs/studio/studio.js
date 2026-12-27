'use strict';

const by = id => document.getElementById(id);
const paths = {
  film:'M3 3H21V21H3Z M7 3V21 M17 3V21 M3 8H7 M17 8H21 M3 16H7 M17 16H21 M7 12H17',
  books:'M3 4V20 M7 4V20 M11 4V20 M15 5L18 4L22 19L19 20Z',
  cc:'M2 5H22V19H2Z M10 10C5 6 5 18 10 14 M18 10C13 6 13 18 18 14',
  down:'M12 3V15 M7 10L12 15L17 10 M4 15V20H20V15',
  guides:'M3 9V3H9 M15 3H21V9 M21 15V21H15 M9 21H3V15 M9 12H15 M12 9V15',
  reset:'M4 10A8 8 0 1 1 5 16 M4 4V10H10',
  wide:'M2 6H22V18H2Z', tall:'M6 2H18V22H6Z',
  home:'M4 5V19 M19 5V19L8 12Z',end:'M20 5V19 M5 5V19L16 12Z',
  back:'M6 6V18 M17 6L10 12L17 18',next:'M18 6V18 M7 6L14 12L7 18',
  play:'M6 4L20 12L6 20Z',pause:'M6 4H10V20H6Z M14 4H18V20H14Z',
  loop:'M3 10V8Q3 5 6 5H19L16 2 M19 5L16 8 M21 14V16Q21 19 18 19H5L8 22 M5 19L8 16',
  tag:'M3 3H12L22 13L13 22L3 12Z M8 8H9',
  zoom:'M18 10A8 8 0 1 1 2 10A8 8 0 0 1 18 10 M16 16L22 22 M6 10H14 M10 6V14',
  eye:'M1 12Q12 -4 23 12Q12 28 1 12Z M15 12A3 3 0 1 1 9 12A3 3 0 0 1 15 12',
  hidden:'M3 3L21 21 M3 9L1 12Q7 20 14 19 M9 5Q17 4 23 12L20 16'
};
function icon(name) {
  const fill = ['play','pause','home','end'].includes(name) ? 'currentColor':'none';
  return '<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="'+fill+'"><path d="'+paths[name]+'"/></svg>';
}
document.querySelectorAll('[data-i]').forEach(i => i.innerHTML = icon(i.dataset.i));

const params = new URLSearchParams(location.search);
const names = ['Crank','Connecting rod','Piston','Stroke'];
const defaults = [['The crank','rotates.'],['The rod','transfers force.'],['The piston','slides.'],['One turn,','two strokes.']];
const state = {cc:true,labels:true,zoom:true, words:defaults.map(pair=>pair.slice()), size:35, color:'#ff4258'};
const tracks = {cc:by('subtitles'),labels:by('callouts'),zoom:by('zoom')};
const canvas = by('canvas');
const pad = n => String(n).padStart(2,'0');
const clock = n => '00:00:'+pad(Math.floor(n/30))+':'+pad(n%30);
const phase = () => Math.floor(frame/90);
const press = (element, on) => element.setAttribute('aria-pressed',on);
const paint = () => drawScene(canvas,frame,tall,state,names);
let frame = Math.min(359,Math.max(0,parseInt(params.get('frame') ?? "101",10)||0));
let tall = params.has('vertical'), loop = true, playing = false, start, raf;

function select(index) {
  by('number').textContent = pad(index+1)+' / 04';
  [by('text').value,by('highlight').value] = state.words[index];
  for(const row of [by('scenes'),tracks.cc]) {
    [...row.children].forEach((child,i)=>child.setAttribute('aria-current',i===index));
  }
}
function display(next) {
  const previous = phase();
  frame = Math.min(359,Math.max(0,next));
  if(phase()!==previous)select(phase());
  by('head').style.left = frame/3.6+'%';
  by('lanes').setAttribute('aria-valuenow',frame);
  by('lanes').setAttribute('aria-valuetext',clock(frame));
  by('clock').textContent = clock(frame);
  paint();
}
function tick(time) {
  const next = Math.max(0,Math.floor((time-start)*.03));
  if(!loop && next>=360){seek(359);return}
  if(next%360!==frame)display(next%360);
  raf = requestAnimationFrame(tick);
}
function play(on) {
  cancelAnimationFrame(raf);
  playing = on;
  by('play').innerHTML = icon(on?'pause':'play');
  by('play').title = on?'Pause (Space)':'Play (Space)';
  by('play').setAttribute('aria-label',on?'Pause':'Play');
  if(on){
    if(frame===359) display(0);
    start = performance.now()-frame*1000/30;
    raf = requestAnimationFrame(tick);
  }
}
function seek(n){play(false);display(n)}
function ratio(vertical) {
  tall = vertical;
  canvas.width = tall?1080:1920;
  canvas.height = tall?1920:1080;
  by('viewport').classList.toggle('tall',tall);
  by('format').textContent = canvas.width+' × '+canvas.height+' / 30 fps';
  press(by('wide'),!tall);press(by('tall'),tall);
  paint();
}

function thumb(at,width){
  const c = document.createElement('canvas');
  c.width = width; c.height = width*9/16;
  drawScene(c,at,false,{...state,cc:false,labels:false},names);
  return c;
}
for(let i=0;i<12;i++){
  const tick = document.createElement('span');
  tick.textContent = pad(i)+'s';
  by('ruler').append(tick);
  by('strip').append(thumb(i*30+10,224));
}
for(const [x,y] of [[450,32],[512.5,10],[787.5,10],[850,32]]){
  const key = document.createElement('i');
  key.style.left=x/12+'%'; key.style.top=y/42*100+'%';
  by('zoom').append(key);
}
names.forEach((name,index)=>{
  const scene = document.createElement('button');
  const at = 90*index;
  scene.append(thumb(at+36,288));
  const label = document.createElement('span');
  label.textContent = name;
  const time = document.createElement('code');
  time.textContent = '00:'+pad(index*3);
  label.append(time);scene.append(label);
  scene.onclick = ()=>seek(at);
  by('scenes').append(scene);
  for(const [row,text] of [[tracks.cc,state.words[index].join(' ')],[tracks.labels,name.toUpperCase()]]){
    const clip=document.createElement('span');
    clip.textContent = text;
    row.append(clip);
  }
});

function updateTracks(){
  press(by('cc'),state.cc);
  document.querySelectorAll('[data-track]').forEach(button=>{
    const key = button.dataset.track;
    press(button,state[key]);
    button.querySelector(':scope > svg')?.remove();
    button.insertAdjacentHTML('beforeend',icon(state[key]?'eye':'hidden'));
    tracks[key].classList.toggle('off',!state[key]);
  });
  paint();
}
document.querySelectorAll('[data-track]').forEach(button=>{
  button.onclick = ()=>{
    const key = button.dataset.track;
    state[key]=!state[key]; updateTracks();
  };
});
by('cc').onclick = ()=>{state.cc=!state.cc;updateTracks()};
function panel(id,button,open){by(id).hidden=!open;press(by(button),open)}
by('library').onclick=()=>panel('bin','library',by('bin').hidden);
by('guides').onclick=()=>panel('safe','guides',by('safe').hidden);
by('wide').onclick=()=>ratio(false);
by('tall').onclick=()=>ratio(true);
by('play').onclick=()=>play(!playing);
by('loop').onclick=()=>press(by('loop'),loop=!loop);
by('back').onclick=()=>seek(frame-1);
by('next').onclick=()=>seek(frame+1);
by('home').onclick=()=>seek(0);
by('end').onclick=()=>seek(359);
const narrow = matchMedia('(max-width:930px)');
narrow.onchange=()=>panel('bin','library',!narrow.matches);
by('scenes').addEventListener('click',e=>{
  if(narrow.matches&&e.target.closest('button'))panel('bin','library',false);
});

function color(value){
  state.color=value;
  by('highlight').style.color=value;
  for(const swatch of by('colors').children)press(swatch,swatch.value===value);
  paint();
}
for(const [name,value] of Object.entries({Blood:'#ff4258',Gold:'#ffca62',Mint:'#7ce6bc',Blue:'#93baed',White:'#f4f2ee'})){
  const swatch=document.createElement('button');
  swatch.title=name;swatch.value=value;swatch.style.background=value;
  swatch.setAttribute('aria-label',name);
  swatch.onclick=()=>color(value);by('colors').append(swatch);
}
function size(n){
  state.size=n;
  by('size').value=n;
  document.querySelector('output').value=n+' px';
  paint();
}
by('size').oninput=e=>size(Number(e.target.value));
function edit(){
  play(false);
  const i=phase();
  state.words[i]=[by('text').value,by('highlight').value];
  tracks.cc.children[i].textContent=state.words[i].join(' ');
  state.cc=true;
  updateTracks();
}
for(const id of ['text','highlight']){
  by(id).oninput=edit;
  by(id).onfocus=()=>play(false);
}
by('reset').onclick=()=>{
  [by('text').value,by('highlight').value]=defaults[phase()];
  color('#ff4258');size(35);edit();
};

function scrub(event){
  const box=by('lanes').getBoundingClientRect();
  seek(Math.floor(360*(event.clientX-box.left)/box.width));
}
by('lanes').onpointerdown=e=>{by('lanes').setPointerCapture(e.pointerId);scrub(e)};
by('lanes').onpointermove=e=>{if(by('lanes').hasPointerCapture(e.pointerId))scrub(e)};
document.addEventListener('keydown',e=>{
  if(e.target.matches('input')||e.metaKey||e.ctrlKey||e.altKey)return;
  const step=e.shiftKey?30:1;
  const keys={ArrowLeft:()=>seek(frame-step),ArrowRight:()=>seek(frame+step),Home:()=>seek(0),End:()=>seek(359),g:()=>by('guides').click()};
  if(!e.target.matches('button,a'))keys[' ']=()=>play(!playing);
  if(keys[e.key]){e.preventDefault();keys[e.key]()}
});
document.addEventListener('visibilitychange',()=>{if(document.hidden)play(false)});
function download(blob,name){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
by('save').onclick=()=>{
  const name='slider-crank-'+frame+'.png';
  canvas.toBlob(blob=>download(blob,name));
};
by('srt').onclick=()=>{
  const stamp=i=>'00:00:'+pad(i*3)+',000';
  const srt=state.words.map((pair,i)=>[i+1,stamp(i)+' --> '+stamp(i+1),pair.join(' ').trim(),''].join('\n')).join('\n');
  download(new Blob([srt],{type:'application/x-subrip'}),'slider-crank.srt');
};

ratio(tall);
size(state.size);color(state.color);
panel('bin','library',params.get('library')!=='0'&&!narrow.matches);
panel('safe','guides',params.has('guides'));
press(by('loop'),loop);
updateTracks();select(phase());display(frame);

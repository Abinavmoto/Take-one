'use strict';
const views = {
  wide: ['frame=101', 'Scrub the timeline and follow the connecting rod.',
    'Take One browser editor with a slider-crank animation, four timeline tracks and the caption inspector'],
  tall: ['frame=204&vertical=1&guides=1', 'Check the piston and subtitles inside the vertical guides.',
    'A vertical piston animation with two framing guides and the 9:16 canvas selected'],
  text: ['frame=30&library=0', 'Edit a line, highlight a word and save the subtitles.',
    'The crank scene in a wide workspace with editable caption text, size and highlight controls']
};
const buttons = document.querySelectorAll('[data-view]');
const preview = document.querySelector('#preview');
const image = preview.querySelector('img');
for (const button of buttons) {
  button.addEventListener('click', () => {
    const id = button.dataset.view;
    const [params,detail,alt] = views[id];
    buttons.forEach(b => b.setAttribute('aria-pressed', b === button));
    document.querySelector('#detail').textContent = detail;
    image.alt = alt;
    document.querySelector('.expand').href = image.src = 'assets/'+id+'.webp';
    document.querySelector('#launch').href = preview.href = 'studio/index.html?'+params;
    preview.setAttribute('aria-label','Try the '+button.textContent+' view in the browser');
  });
}

for (const button of document.querySelectorAll('[data-copy]')) {
  const label = button.querySelector('span');
  let timer;
  button.addEventListener('click', async () => {
    const command = document.getElementById(button.dataset.copy);
    clearTimeout(timer);
    try {
      await navigator.clipboard.writeText(command.textContent);
      label.textContent = 'copied';
    } catch {
      const selection = window.getSelection();
      selection.selectAllChildren(command);
      label.textContent = 'select & copy';
    }
    timer = setTimeout(() => label.textContent = 'copy', 2300);
  });
}

// Print an audio waveform as halftone dots. Redraw only when the layout changes.
const canvas = document.querySelector('#signal');
function printWave() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(w*ratio);
  canvas.height = Math.round(h*ratio);
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio,ratio);
  let seed = 74;
  const rand = () => (seed = seed*16807%2147483647)/2147483647;
  const g = Math.max(2, Math.min(4,w/180));
  const y0 = h*.49;
  const peaks = [[.19,.05,.09],[.34,.11,.12],[.51,.35,.09],[.59,.69,.06],
    [.66,.27,.07],[.76,1,.045],[.85,.65,.06],[.96,.18,.08]];
  ctx.fillStyle = '#dc1f3a';
  for (let x=0; x<w; x+=g) {
    const t = x/w;
    const energy = peaks.reduce((e,[c,a,s])=> e+a*Math.exp(-((t-c)**2)/(s*s)),0);
    const height = 1+(.45+.55*rand())*energy*h*.48;
    for(let y=-Math.floor(h*.48/g);y<=Math.floor(h*.48/g);y++) {
      const amp = 1-Math.abs(y*g)/height;
      const ink = rand();
      if (amp < 0 && ink > Math.exp(amp*1.8)*.23) continue;
      const fade = Math.min(1,t*2.1);
      ctx.globalAlpha = fade*(amp>0?.56+.44*ink:.28+.42*rand());
      const r = g*(amp>0?.17+.23*ink+.08*amp:.16*rand());
      ctx.beginPath();
      ctx.arc(x,y0+g*y,r,0,2*Math.PI);
      ctx.fill();
    }
  }
}
new ResizeObserver(printWave).observe(canvas);

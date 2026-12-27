// A translucent veil of ink. CSS upscales the small field over the paper.
(() => {
  const canvas = document.getElementById('ink-field');
  const ctx = canvas?.getContext('2d');
  if (!ctx) return;
  const mast = canvas.parentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const w = canvas.width = 288, h = canvas.height = 136;
  const frame = ctx.createImageData(w, h);
  const field = new Float32Array(64 * 64);
  let seed = 117;
  for (let i = 0; i < field.length; i++) {
    seed = seed * 16807 % 2147483647;
    field[i] = seed / 2147483647;
  }

  function noise(x, y) {
    const i = Math.floor(x), j = Math.floor(y);
    const left = i & 63, right = (i + 1) & 63;
    const top = (j & 63) * 64, bottom = ((j + 1) & 63) * 64;
    x -= i;
    y -= j;
    x *= x * (3 - 2 * x);
    y *= y * (3 - 2 * y);
    const a = field[top + left] * (1 - x) + field[top + right] * x;
    const b = field[bottom + left] * (1 - x) + field[bottom + right] * x;
    return a * (1 - y) + b * y;
  }

  let time = 0, drift = 0, target = 0, timer, visible = false;
  function paint() {
    drift += (target - drift) * .08;
    for (let row = 0; row < h; row++) {
      const y = row / h;
      const edge = 1 - ((y - .18) / .72) ** 2;
      for (let col = 0; col < w; col++) {
        const x = col / w, p = (row * w + col) * 4;
        const mask = edge - ((x - .21) / .61) ** 2;
        if (mask <= 0) continue;
        const u = x * 7 - time + drift, v = y * 4 + time * .25;
        const bend = noise(u, v) + .28 * noise(3 * u, 2 * v);
        const body = noise(u + bend, 1.7 * v + 2 * bend);
        const wisp = noise(2 * u + body, 5 * v + 5 * bend);
        frame.data[p] = 36;
        frame.data[p + 1] = 12;
        frame.data[p + 2] = 16;
        frame.data[p + 3] = mask * mask * (body * 175 + wisp * 105 - 65);
      }
    }
    ctx.putImageData(frame, 0, 0);
    if (visible && !document.hidden && !reduced.matches) {
      time += .004;
      timer = setTimeout(paint, 80);
    }
  }

  function update() {
    clearTimeout(timer);
    if (visible && !document.hidden && !reduced.matches) paint();
  }
  paint();
  if (!window.IntersectionObserver || !reduced.addEventListener) return;
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    update();
  }).observe(mast);
  document.addEventListener('visibilitychange', update);
  reduced.addEventListener('change', update);
  mast.addEventListener('pointermove', event => {
    target = .32 * (event.clientX / innerWidth - .5);
  });
  mast.addEventListener('pointerleave', () => { target = 0; });
})();

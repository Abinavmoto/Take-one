// Synthetic encoder timing. Excludes frame generation, MP4 packing and I/O.
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { createBloodAVC } from '../../docs/studio/blood-avc.js';

const wasm = readFileSync(new URL('../../docs/studio/blood-avc.wasm', import.meta.url));
const module = await WebAssembly.compile(wasm);
const width = 1920, height = 1080, fps = 30, warmup = 5, frames = 30;
console.log(process.version, process.platform, process.arch, wasm.length, 'byte codec');
for (const scene of ['static', 'title', 'full change']) {
  const encoder = await createBloodAVC(module);
  const ptr = encoder.avc_init(width,height,fps);
  const input = new Uint32Array(encoder.memory.buffer,ptr,width*height);
  const frame = new Uint32Array(width*height);
  frame.fill(0xff443322);
  if (scene === 'full change') {
    let seed = 137;
    for (let i=0; i<frame.length; i++) {
      seed = (Math.imul(seed,1664525)+1013904223)>>>0;
      frame[i] = 0xff000000 | (seed>>>8);
    }
  }
  const elapsed = [];
  let bytes = 0;
  for (let j=0; j<warmup+frames; j++) {
    if (scene === 'full change') {
      for (let i=0; i<frame.length; i++) frame[i] ^= 0x777777;
    }
    input.set(frame);
    if (scene === 'title') {
      for (let y=220; y<360; y++) {
        const x=y*width+2*j+100;
        input.fill(0xffdd2020,x,x+140);
      }
    }
    const start = performance.now();
    const n = encoder.avc_encode(j===warmup);
    const dt = performance.now() - start;
    if (!n) throw Error('Encoder rejected a frame');
    if (j>=warmup) { bytes+=n; elapsed.push(dt); }
  }
  const ms = elapsed.reduce((a,b)=>a+b,0);
  elapsed.sort((a,b)=>a-b);
  console.log({
    scene, frames, bytes, level: encoder.avc_level(),
    elapsedMs: +ms.toFixed(1), framesPerSecond: +(1000*frames/ms).toFixed(1),
    medianMs: +elapsed[frames/2].toFixed(2), largestMs: +elapsed[frames-1].toFixed(2)
  });
  encoder.avc_free();
}

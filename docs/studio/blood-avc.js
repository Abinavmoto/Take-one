// Browser binding only. The freestanding Blood module writes every NAL unit.
// One instance per export. Keep the RGBA pointer returned by avc_init, then
// copy each length-prefixed AVC sample before calling avc_encode again.
export async function createBloodAVC(bytes) {
  if (bytes === undefined) {
    const response = await fetch(new URL('./blood-avc.wasm', import.meta.url));
    if (!response.ok) throw Error('Could not load the local Blood AVC module.');
    bytes = await response.arrayBuffer();
  }
  const compiled = await WebAssembly.instantiate(bytes, {});
  const e = (compiled.instance || compiled).exports;
  e.__wasm_call_ctors?.();
  let w, h, fps, input = 0, prev, out, config, count, frame, key;
  let size, reference, capacity, allocation, windowSizes, total, level, index, configLevel, id;
  function init(width, height, rate, mode='exact') {
    if (mode!=='exact' && mode!=='balanced') return 0;
    if (![width, height, rate].every(Number.isInteger) || width < 2 || height < 2 ||
        width % 2 || height % 2 || width > 1920 || height > 1920 ||
        width * height > 2073600 || rate < 1 || rate > 30) return 0;
    const blocks = Math.ceil(width/16) * Math.ceil(height/16);
    if (blocks > 8192) return 0;
    if (input) { e.blood_free(input, allocation); input = 0; }
    size = width * height * 4;
    // Balanced keeps the reconstructed 4:2:0 macroblocks after the original
    // RGBA frame, so the reference matches the decoder at each step.
    reference = size + (mode === 'balanced' ? blocks * 384 : 0);
    capacity = blocks * 400 + 128 + (mode === 'balanced' ? 4096 : 0);
    allocation = size + reference + capacity + 128;
    input = e.blood_alloc(allocation, 16) >>> 0;
    if (!input) return 0;
    w = width; h = height; fps = rate;
    prev = input + size;
    out = prev + reference;
    config = out + capacity;
    index = frame = id = key = total = 0;
    windowSizes = new Uint32Array(fps);
    level = configLevel = 41;
    count = e.avc_config(config, 128, w, h, fps, level);
    return count ? input : 0;
  }
  function encode(forceKey) {
    if (!input) return 0;
    key = Number(!index || !!forceKey || frame >= fps * 4);
    if (key) { frame = 0; id ^= 1; }
    const n = e.avc_encode(input, size, prev, reference, out, capacity, w, h, frame, id);
    if (n <= 0 || n > capacity) return 0;
    new Uint8Array(e.memory.buffer).copyWithin(prev, input, prev);
    // Select a conservative rate tier from the largest rolling second.
    total += n - windowSizes[index % fps];
    windowSizes[index % fps] = n;
    const bits = total * 8;
    const needed = bits <= 50e6 ? 41 : bits <= 135e6 ? 50 :
      bits <= 240e6 ? 51 : bits <= 480e6 ? 61 : 62;
    level = Math.max(level, needed);
    index++; frame++;
    return n;
  }
  function configPtr() {
    if (level !== configLevel) {
      count = e.avc_config(config, 128, w, h, fps, level);
      configLevel = level;
    }
    return config;
  }
  return {
    memory: e.memory,
    avc_init: init, avc_encode: encode, avc_output: () => out, avc_key: () => key,
    avc_config: configPtr, avc_config_size: () => count, avc_level: () => level,
    avc_free() {
      if (input) e.blood_free(input, allocation);
      input = 0;
    }
  };
}

# Rendering backends

The editor probes [WebGPU](https://developer.mozilla.org/en-US/docs/Web/API/WebGPU_API) on a secure origin. A hardware adapter activates two WGSL rendering passes. A 1024 × 1024 light-space depth texture supplies contact shadows. The main pass shades the mechanism and custom triangles with four-sample antialiasing. A small uniform buffer carries pose matrices, camera basis, lighting and material accent. Up to three vertex buffers stay resident so motion usually requires no geometry upload.

- Preview and compact video can present frames directly from a GPU canvas on hardware adapters.
- The Blood video encoder consumes CPU-visible pixel bytes. Its WebGPU path resolves into an offscreen RGBA texture, copies aligned rows into a GPU buffer, and maps it asynchronously. The canvas compositor adds the backdrop, grades and captions before Blood WebAssembly receives the frame. This transfer still has a cost.
- A missing adapter, setup error or lost GPU device falls back to WebGL 2 or the existing CPU z-buffer. Software adapters are skipped by default. The status describes the model renderer. It does not describe the H.264 encoder.

## Test

```sh
CHROMIUM=/path/to/chromium python tests/web/webgpu.py
```

The test explicitly opts into SwiftShader for the headless host. It runs the two real shader passes and copies resolved colors from the offscreen texture. It verifies moving crank geometry in landscape and portrait, and a designer-supplied custom mesh with green faces. In one run, 2,956 landscape pixels and 2,109 portrait pixels passed the red-accent check. The custom mesh yielded 5,341 green pixels. The test does not depend on those exact counts.

There is no physical GPU on the test host. This Chromium build lost its software WebGPU presentation surface, so no direct-canvas acceleration or Mac throughput gain is claimed. A separately tested offscreen texture uses no presentation surface. For a hardware-capable test host, set `SOFTWARE_GPU=0` when running the test and check the reported adapter type.

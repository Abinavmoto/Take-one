"""Run with CHROMIUM=/path/to/browser python3 tests/web/model_test.py.

Set MODEL_GL_TEST=1 to test emulated WebGL 2 as well as the CPU path.
Set MODEL_SHOTS to keep the example renders.
"""
import base64
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
source = (ROOT / 'docs/studio/model.js').read_text()
dest = os.getenv('MODEL_SHOTS')

CASES = {
    'wide':    [1280, 720, 0, {}],
    'tall':    [540, 960, 1.7, {}],
    'explode': [960, 540, 2, {'orbit': -45, 'explode': 1}],
    'obj':     [640, 360, .2, {'file': True}],
    'side':    [960, 540, .55, {'orbit': 10, 'tilt': -10, 'color': '#26c6ae'}],
}
SETUP = r"""async ([source,mode])=>{
  const get=OffscreenCanvas.prototype.getContext
  OffscreenCanvas.prototype.getContext=function(type,options){
    if(type==='webgl2'){
      if(mode==='cpu')return null
      if(mode==='gl')options={...options,failIfMajorPerformanceCaveat:false}
    }
    const g=get.call(this,type,options)
    if(g&&type==='webgl2'){
      if(mode==='gl')g.getExtension=()=>null
      const draw=g.drawArrays.bind(g)
      g.drawArrays=(...args)=>{window.gpu=true;draw(...args)}
    }
    return g
  }
  const {renderModel,parseOBJ}=await import(URL.createObjectURL(new Blob([source],{type:'text/javascript'})))
  const c=document.querySelector('#test'),ctx=c.getContext('2d',{willReadFrequently:true})
  const mesh=parseOBJ('v -1 0 1\nv -1 0 -1\nv 1 0 -1\nv 1 0 1\nv 0 1.7 0\nf 1 2 3 4\nf -5 -4 -1\nf 2 3 5\nf 3 4 5\nf 4 1 5')
  if(mesh.indices.length!==18||mesh.indices[6]!==0) throw Error('triangulation')
  for(const bad of ['','v 0 0 1\nf -2 -1 0','v x y z','f 1 2 4']) {
    let ok=false
    try{parseOBJ(bad)}catch{ok=true}
    if(!ok) throw Error('Accepted invalid OBJ.')
  }
  function test(w,h,t,p){
    if(c.width!==w||c.height!==h){c.width=w;c.height=h}
    renderModel(ctx,w,h,t,p.file?{...p,mesh}:p,true)
  }
  window.shot=([w,h,t,p])=>{
    test(w,h,t,p)
    if(mode==='gl'&&!window.gpu) throw Error('WebGL path unavailable')
    const data=ctx.getImageData(0,0,w,h).data
    let red=0
    for(let i=0;i<data.length;i+=4)if(data[i]-data[i+2]>32)red++
    if(!p.color&&red<w*h*.002)throw Error('Missing accent geometry')
    return c.toDataURL().split(',')[1]
  }
  window.reuse=()=>{
    test(640,360,.5,{})
    const fast=c.toDataURL()
    renderModel(ctx,640,360,.5,{})
    if(c.toDataURL()!==fast)throw Error('Full-frame path changed output')
    const other=new OffscreenCanvas(360,640).getContext('2d')
    other.globalAlpha=.5
    other.fillStyle='#fde100'
    renderModel(other,360,640,0,{radius:42,rod:144})
    const rgba=other.getImageData(0,0,360,640).data
    for(let i=3;i<rgba.length;i+=4)if(Math.abs(rgba[i]-127.5)>1)throw Error('Incorrect composite alpha')
    if(other.globalAlpha!==.5||other.fillStyle!=='#fde100')throw Error('Context state changed')
  }
  window.transparent=()=>{
    // Without the backdrop only model pixels are painted, once, at clip opacity.
    const g=new OffscreenCanvas(320,180).getContext('2d')
    g.globalAlpha=.5
    renderModel(g,320,180,.2,{mesh},true,false)
    const rgba=g.getImageData(0,0,320,180).data
    let covered=0
    for(let i=3;i<rgba.length;i+=4){
      if(rgba[i]>129)throw Error('Model painted more than once')
      if(rgba[i]>120)covered++
    }
    if(rgba[3]||rgba[rgba.length-1])throw Error('Backdrop drawn in a transparent render')
    if(covered<320*180*.01)throw Error('Missing model pixels')
  }
  window.bench=([w,h,n])=>{
    for(let i=0;i<2;i++)test(w,h,i/30,{})
    const start=performance.now()
    for(let i=0;i<n;i++){
      test(w,h,i/30,{orbit:i-20})
      ctx.getImageData(0,0,w,h)
    }
    return (performance.now()-start)/n
  }
}"""


def run(browser, mode):
    page = browser.new_page()
    page.on('pageerror', lambda e: print(e, flush=True))
    page.set_content('<canvas id="test"></canvas>')
    page.evaluate(SETUP, [source, mode])
    wide = None
    for name, args in CASES.items():
        data = base64.b64decode(page.evaluate('args=>window.shot(args)', args))
        if dest:
            (Path(dest) / f'model-{name}-{mode}.png').write_bytes(data)
        if name == 'wide':
            wide = data
    page.evaluate('window.reuse()')
    page.evaluate('window.transparent()')
    assert base64.b64decode(page.evaluate('args=>window.shot(args)', CASES['wide'])) == wide
    path = page.evaluate("window.gpu?'WebGL':'software'")
    print(mode, path, 'OBJ, animation, repeated canvas sizes, clip opacity, transparent model passed', flush=True)
    if mode == 'auto':
        for size in [[640, 360, 12], [1920, 1080, 8]]:
            ms = page.evaluate('args=>window.bench(args)', size)
            print(path, size, f'{ms:.2f} ms/frame including RGBA readback', flush=True)
    page.close()
    return path


if __name__ == '__main__':
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                    args=['--disable-dev-shm-usage', '--enable-unsafe-swiftshader'])
        path = run(browser, 'auto')
        if path == 'WebGL':
            run(browser, 'cpu')
        elif os.getenv('MODEL_GL_TEST'):
            run(browser, 'gl')
        browser.close()

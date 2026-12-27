// WebGPU draws the same geometry, poses and materials as the existing
// renderer. Only a uniform buffer changes between frames of a static mesh.
import {modelBackend,setAccelerator} from './model.js'
export const gpuStatus=()=>modelBackend()

const shader=`
struct Scene {
  body: array<mat4x4f,8>,
  right: vec4f, up: vec4f, eye: vec4f,
  lightX: vec4f, lightY: vec4f, lightZ: vec4f,
  center: vec4f, accent: vec4f, proj: vec4f,
}
@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var shadowMap: texture_depth_2d;
@group(0) @binding(2) var shadowSampler: sampler_comparison;

struct Input {
  @location(0) pos: vec3f,
  @location(1) normal: vec3f,
  @location(2) material: vec4f,
  @location(3) part: f32,
}
struct Fragment {
  @builtin(position) clip: vec4f,
  @location(0) point: vec3f,
  @location(1) normal: vec3f,
  @location(2) material: vec4f,
  @location(3) light: vec3f,
}

fn lightSpace(p: vec3f) -> vec3f {
  let axisX=dot(p,scene.lightX.xyz)/scene.proj.z;
  let axisY=dot(p,scene.lightY.xyz)/scene.proj.z;
  return vec3f(axisX,axisY,.5-dot(p,scene.lightZ.xyz)/640.);
}
fn project(p: vec3f) -> vec3f{
  return vec3f(dot(p,scene.right.xyz),dot(p,scene.up.xyz),dot(p,scene.eye.xyz));
}
@vertex fn depth(input: Input) -> @builtin(position) vec4f {
  let transform=scene.body[u32(input.part)];
  let p=(transform*vec4f(input.pos,1.)).xyz-scene.center.xyz;
  return vec4f(lightSpace(p),1.);
}
@vertex fn pose(input: Input) -> Fragment {
  let transform=scene.body[u32(input.part)];
  let p=(transform*vec4f(input.pos,1.)).xyz-scene.center.xyz;
  let cam=project(p);
  let z=1.-cam.z*.00057;
  let xy=cam.xy*scene.proj.xy+vec2f(0.,.056)*z;
  var out: Fragment;
  out.clip=vec4f(xy,z*.5-cam.z/680.,z);
  out.point=p;
  out.normal=(transform*vec4f(input.normal,0.)).xyz;
  out.material=input.material;
  out.light=lightSpace(p);
  return out;
}

fn coat(d: vec3f,axis: vec3f,sharp: f32)->f32 {
  return pow(max(dot(d,normalize(axis)),0.),sharp);
}
fn visibility(p: vec3f,bias: f32)->f32 {
  let uv=p.xy*vec2f(.5,-.5)+vec2f(.5);
  let z=p.z-bias;
  let dx=vec2f(.00083,.00083);
  let dy=vec2f(.00083,-.00083);
  return .25*(textureSampleCompareLevel(shadowMap,shadowSampler,uv+dx,z)
    +textureSampleCompareLevel(shadowMap,shadowSampler,uv-dx,z)
    +textureSampleCompareLevel(shadowMap,shadowSampler,uv+dy,z)
    +textureSampleCompareLevel(shadowMap,shadowSampler,uv-dy,z));
}
@fragment fn illuminate(input: Fragment)->@location(0) vec4f {
  let v=normalize(scene.eye.xyz-input.point*.00057);
  let n0=normalize(input.normal);
  let n=select(n0,-n0,dot(n0,v)<0.);
  let r=project(reflect(-v,n));
  let ndl=max(0.,dot(n,scene.lightZ.xyz));
  let shade=visibility(input.light,.00074+.0017*(1.-ndl));
  let grazing=pow(max(0.,1.-abs(dot(n,v))),3.);
  let horizon=smoothstep(-.57,.98,r.y);
  let sweep=exp(-70.*pow(abs(r.y-.31+.17*r.x),2.));
  let rim=coat(r,vec3f(.76,.36,-.39),12.);
  let key=coat(r,vec3f(-.56,.84,.55),8.);
  let strip=smoothstep(.67,.78,r.x)*(1.-smoothstep(.53,.9,abs(r.y)));
  let soft=exp(-90.*pow(abs(r.y+.70-.15*r.x),2.))*.55;
  let cool=coat(r,vec3f(-.65,-.14,-.74),18.);
  let studio=vec3f(.15,.17,.22)+vec3f(.61,.63,.67)*horizon
    +vec3f(.98,1.02,1.12)*(sweep*.63+soft+strip*.64+cool*.85)
    +vec3f(1.36,1.29,1.16)*(key*1.24+rim*.81);
  let enamel=input.material.a<0.;
  let base=select(input.material.rgb,input.material.rgb*scene.accent.xyz,enamel);
  let occ=.47+.53*shade;
  let diffuse=base*(.45+.57*ndl+.19*dot(n,scene.up.xyz));
  var c=mix(diffuse,base*studio,select(abs(input.material.a)*.84,.34,enamel))*occ;
  c+=vec3f(1.,.94,.9)*(coat(r,vec3f(-.56,.84,.55),68.)*.36+pow(ndl,18.)*.10)*shade;
  c+=vec3f(.76,.85,1.)*(.11*rim+.27*grazing+strip*.04)*occ;
  c+=scene.accent.xyz*pow(max(0.,dot(n,-scene.up.xyz)),3.)*.085;
  let shoulder=vec3f(.77);
  let highlight=exp(-4.*max(vec3f(0.),c-shoulder));
  return vec4f(min(c,shoulder)+.23*(vec3f(1.)-highlight),1.);
}
`

async function createRenderer(device,offscreenOnly) {
  const canvas=typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(1,1):document.createElement('canvas')
  const context=offscreenOnly?null:canvas.getContext('webgpu')
  if(!offscreenOnly&&!context)throw Error('No GPU canvas')
  const format='rgba8unorm',depthFormat='depth24plus'
  context?.configure({device,format,alphaMode:'premultiplied',usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC})
  const module=device.createShaderModule({code:shader,label:'Take One • 3D'})
  const buffers=[{arrayStride:44,attributes:[
    {shaderLocation:0,offset:0,format:'float32x3'},
    {shaderLocation:1,offset:12,format:'float32x3'},
    {shaderLocation:2,offset:24,format:'float32x4'},
    {shaderLocation:3,offset:40,format:'float32'}
  ]}]
  const pipeline=(depth)=>device.createRenderPipelineAsync({
    label:depth?'Take One • shadows':'Take One • material',
    layout:'auto',vertex:{module,entryPoint:depth?'depth':'pose',buffers},
    ...(depth?{}:{fragment:{module,entryPoint:'illuminate',targets:[{format}]},multisample:{count:4}}),
    depthStencil:{format:depthFormat,depthWriteEnabled:true,depthCompare:'less'}
  })
  const [depth,main]=await Promise.all([pipeline(true),pipeline(false)])
  const uniforms=new Float32Array(128+9*4)
  const buffer=device.createBuffer({size:uniforms.byteLength,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST})
  const shadow=device.createTexture({size:[1024,1024],format:depthFormat,
    usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING}).createView()
  const sampler=device.createSampler({compare:'less-equal',magFilter:'linear',minFilter:'linear'})
  const frameBinding={binding:0,resource:{buffer}}
  const depthGroup=device.createBindGroup({layout:depth.getBindGroupLayout(0),entries:[frameBinding]})
  const sceneGroup=device.createBindGroup({layout:main.getBindGroupLayout(0),entries:[
    frameBinding,{binding:1,resource:shadow},{binding:2,resource:sampler}]})
  const geometry=new Map()
  let color,zbuf,output,readback
  const texture=fmt=>device.createTexture({size:[canvas.width,canvas.height],format:fmt,sampleCount:4,
    usage:GPUTextureUsage.RENDER_ATTACHMENT})
  function draw(target,f,verts) {
    const {w,h,k,center,view,sun,extent,transforms,accent}=f
    if(!color||canvas.width!==w||canvas.height!==h){
      color?.destroy();zbuf?.destroy()
      output?.destroy();readback?.destroy();output=readback=null
      canvas.width=w;canvas.height=h
      color=texture(format);zbuf=texture(depthFormat)
    }
    const pitch=Math.ceil(4*w/256)*256
    if(!target&&!output){
      output=device.createTexture({size:[w,h],format,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC})
      readback=device.createBuffer({size:pitch*h,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST})
    }
    let vbo=geometry.get(verts)
    if(!vbo){
      if(geometry.size>=3){
        const oldest=geometry.keys().next().value
        geometry.get(oldest).destroy()
        geometry.delete(oldest)
      }
      vbo=device.createBuffer({size:verts.byteLength,usage:GPUBufferUsage.VERTEX|GPUBufferUsage.COPY_DST})
      device.queue.writeBuffer(vbo,0,verts)
      geometry.set(verts,vbo)
    }
    uniforms.set(transforms)
    for(let i=0;i<3;i++)for(let j=0;j<3;j++){
      uniforms[128+i*4+j]=view[i*3+j]
      uniforms[140+i*4+j]=sun[i*3+j]
    }
    uniforms.set(center,152);uniforms.set(accent,156)
    uniforms.set([k*2/w,k*2/h,extent],160)
    device.queue.writeBuffer(buffer,0,uniforms)
    const commands=device.createCommandEncoder()
    for(const shadows of [true,false]){
      const pass=commands.beginRenderPass({
        colorAttachments:shadows?[]:[{view:color.createView(),resolveTarget:(target?context.getCurrentTexture():output).createView(),
          clearValue:[0,0,0,0],loadOp:'clear',storeOp:'discard'}],
        depthStencilAttachment:{view:shadows?shadow:zbuf.createView(),depthClearValue:1,depthLoadOp:'clear',
          depthStoreOp:shadows?'store':'discard'}
      })
      pass.setPipeline(shadows?depth:main)
      pass.setBindGroup(0,shadows?depthGroup:sceneGroup)
      pass.setVertexBuffer(0,vbo)
      pass.draw(verts.length/11)
      pass.end()
    }
    if(!target)commands.copyTextureToBuffer({texture:output},{buffer:readback,bytesPerRow:pitch},[w,h])
    device.queue.submit([commands.finish()])
    if(target){target.drawImage(canvas,0,0);return}
    // The export path never presents an intermediate swapchain image. The
    // caller can wait for this transfer without blocking the browser's UI.
    const dst=readback
    return dst.mapAsync(GPUMapMode.READ).then(()=>{
      try{
        const source=new Uint8Array(dst.getMappedRange())
        const rgba=new Uint8ClampedArray(w*h*4)
        for(let i=0;i<h;i++)rgba.set(source.subarray(i*pitch,i*pitch+w*4),i*w*4)
        // MSAA resolves the transparent silhouette to premultiplied color,
        // whereas the ImageData constructor expects straight alpha.
        for(let i=3;i<rgba.length;i+=4){
          const a=rgba[i]
          if(a===0||a===255)continue
          for(let j=i-3;j<i;j++)rgba[j]=rgba[j]*255/a
        }
        return new ImageData(rgba,w,h)
      }finally{dst.unmap()}
    })
  }
  return draw
}

let initialized
export function initializeGPU({allowSoftware=false}={}){
  return initialized??=openGPU(allowSoftware)
}
async function openGPU(allowSoftware) {
  if(!globalThis.navigator?.gpu)return gpuStatus()
  let device
  function release(){
    setAccelerator(null)
    device?.destroy()
  }
  try{
    const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'})
    if(!adapter)return gpuStatus()
    const info=adapter.info||{}
    const fallback=info.isFallbackAdapter||adapter.isFallbackAdapter||
      /swiftshader|llvmpipe|software rasterizer/i.test([info.vendor,info.architecture,info.description].join(' '))
    if(fallback&&!allowSoftware)return gpuStatus()
    device=await adapter.requestDevice()
    const paint=await createRenderer(device,!!fallback)
    device.lost.then(info=>{if(info.reason!=='destroyed')console.warn('WebGPU device lost',info.message);setAccelerator(null)})
    device.addEventListener('uncapturederror',e=>{
      console.warn('WebGPU unavailable, falling back.',e.error?.message)
      release()
    })
    // Multiple visible objects may share render targets. Serialize command
    // submission until the preceding mapped transfer has been released.
    let next=Promise.resolve()
    setAccelerator({
      name:fallback?'WebGPU · software':'WebGPU',
      readback(frame,vertices){
        const pending=next.then(()=>paint(null,frame,vertices))
        next=pending.catch(()=>{})
        return pending
      },
      draw:!fallback&&function(target,frame,vertices){
        try{paint(target,frame,vertices);return true}
        catch(e){console.warn('WebGPU render fallback.',e);release();return false}
      }
    })
  }catch(e){
    console.warn('WebGPU setup fallback.',e.message)
    release()
  }
  return gpuStatus()
}

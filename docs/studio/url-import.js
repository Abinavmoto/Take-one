import {classifyUrl,SIZE_CAP,filenameFromUrl,mediaHostAllowed} from './url-parse.js'

export const RELAY_KEY='takeone.relayUrl'
export const AUTO_KEY='takeone.autoTranscribe'
export {SIZE_CAP,classifyUrl}

const MESSAGES={
  private:'This post is private.',
  age_gated:'This video is age-gated, so it cannot be imported here.',
  removed:'This post was removed or is unavailable.',
  no_video:'This post has no video.',
  too_large:'This file is too large. Import a file under 512 MiB.',
  relay:'The relay could not be reached.',
  unreachable:'The relay could not be reached.',
  needs_relay:'This link needs a relay. Direct browser download is blocked for YouTube and X posts. Set a Relay URL below, then try again.',
  cors:'This file host blocked the browser download. A relay can fetch it only for X and YouTube media.',
  invalid:'Paste a YouTube, X or direct media link.'
}

export function relayUrl(){
  try{return (localStorage.getItem(RELAY_KEY)||'').trim()}
  catch{return ''}
}
export function setRelayUrl(value){
  const next=String(value||'').trim().replace(/\/$/,'')
  try{
    if(next)localStorage.setItem(RELAY_KEY,next)
    else localStorage.removeItem(RELAY_KEY)
  }catch{}
  return next
}
export function autoTranscribe(){
  try{return localStorage.getItem(AUTO_KEY)==='1'}
  catch{return false}
}
export function setAutoTranscribe(on){
  try{localStorage.setItem(AUTO_KEY,on?'1':'0')}
  catch{}
}

export function importError(code,fallback){
  return MESSAGES[code]||fallback||'Could not import that link.'
}

function fail(code,message){
  const error=Error(message||importError(code))
  error.code=code
  throw error
}

function relayBase(override){
  const value=(override??relayUrl()).trim().replace(/\/$/,'')
  return value
}

async function readError(response){
  try{
    const data=await response.json()
    if(data?.code||data?.error)fail(data.code||'relay',data.error||importError(data.code))
  }catch(error){
    if(error.code)throw error
  }
  fail(response.status===413?'too_large':response.status===404?'removed':'relay',
    response.status===404?MESSAGES.removed:MESSAGES.relay)
}

export async function downloadBlob(url,{onProgress,signal,maxBytes=SIZE_CAP}={}){
  let response
  try{
    response=await fetch(url,{signal,referrerPolicy:'no-referrer',credentials:'omit'})
  }catch(error){
    if(error.name==='AbortError')throw error
    fail('cors',MESSAGES.cors)
  }
  if(!response.ok){
    if(response.status===404)fail('removed',MESSAGES.removed)
    fail('relay','Could not download that file ('+response.status+').')
  }
  const length=Number(response.headers.get('Content-Length')||0)
  if(length>maxBytes)fail('too_large')
  const type=response.headers.get('Content-Type')||''
  if(!response.body){
    const blob=await response.blob()
    if(blob.size>maxBytes)fail('too_large')
    onProgress?.({loaded:blob.size,total:blob.size||length,ratio:1})
    return new Blob([blob],{type:blob.type||type})
  }
  const reader=response.body.getReader()
  const chunks=[]
  let loaded=0
  while(true){
    const {done,value}=await reader.read()
    if(done)break
    loaded+=value.byteLength
    if(loaded>maxBytes){
      try{await reader.cancel()}catch{}
      fail('too_large')
    }
    chunks.push(value)
    onProgress?.({loaded,total:length||0,ratio:length?Math.min(1,loaded/length):0})
  }
  onProgress?.({loaded,total:length||loaded,ratio:1})
  return new Blob(chunks,{type})
}

async function relayResolve(url,relay,signal){
  let response
  try{
    response=await fetch(relay+'/resolve?url='+encodeURIComponent(url),{signal,referrerPolicy:'no-referrer'})
  }catch(error){
    if(error.name==='AbortError')throw error
    fail('unreachable')
  }
  if(!response.ok)await readError(response)
  const data=await response.json()
  if(!data?.ok)fail(data?.code||'relay',data?.error)
  return data
}

async function relayCaptions(track,relay,signal){
  const response=await fetch(relay+'/captions?url='+encodeURIComponent(track.url),{signal,referrerPolicy:'no-referrer'})
  if(!response.ok)return ''
  return response.text()
}

function mediaDownloadUrl(resolved,relay){
  const media=resolved.media?.url
  if(!media)fail('no_video')
  if(!relay)return media
  try{
    const host=new URL(media).hostname
    if(mediaHostAllowed(media) || host==='127.0.0.1' || host==='localhost' || resolved.media?.proxy)
      return relay+'/media?url='+encodeURIComponent(media)
  }catch{}
  return media
}

export async function resolveImport(url,{relay,signal,onProgress}={}){
  const parsed=classifyUrl(url)
  if(parsed.kind==='invalid')fail('invalid',parsed.error)
  const base=relayBase(relay)
  if(parsed.kind==='direct'){
    try{
      const blob=await downloadBlob(parsed.url,{signal,onProgress})
      return {parsed,blob,filename:parsed.name||filenameFromUrl(parsed.url,'download.mp4'),captions:[],via:'direct'}
    }catch(error){
      if(error.code!=='cors' && error.code!=='relay')throw error
      if(!base)fail(error.code==='cors'?'cors':'needs_relay', error.code==='cors'?MESSAGES.cors:MESSAGES.needs_relay)
      const resolved=await relayResolve(parsed.url,base,signal)
      const blob=await downloadBlob(mediaDownloadUrl(resolved,base),{signal,onProgress})
      return {parsed,blob,filename:resolved.filename||parsed.name,captions:resolved.captions||[],resolved,via:'relay',relay:base}
    }
  }
  if(!base)fail('needs_relay')
  const resolved=await relayResolve(parsed.url,base,signal)
  let blob
  try{
    blob=await downloadBlob(resolved.media.url,{signal,onProgress})
  }catch(error){
    if(error.code!=='cors' && error.code!=='relay')throw error
    blob=await downloadBlob(mediaDownloadUrl(resolved,base),{signal,onProgress})
  }
  const captions=[]
  for(const track of resolved.captions||[]){
    try{
      const srt=await relayCaptions(track,base,signal)
      if(srt.trim())captions.push({...track,srt})
    }catch{}
  }
  return {
    parsed,blob,filename:resolved.filename||filenameFromUrl(resolved.media.url,'video.mp4'),
    captions,resolved,via:'relay',relay:base,title:resolved.title
  }
}

export function importPanelMarkup({relay='',auto=false,youtube=false}={}){
  return `
    <p>Paste a YouTube, X or direct media link. The file is saved into Media like a local import.</p>
    <label class="row">Link<input id="importUrl" type="url" placeholder="https://youtu.be/… or https://x.com/…/status/…" spellcheck="false"></label>
    <label class="row">Relay URL<input id="relayUrl" type="url" placeholder="https://takeone-relay.example.workers.dev" value="${relay.replace(/"/g,'&quot;')}" spellcheck="false"></label>
    <p class="tip">Direct MP4 links work when the host allows browser downloads. YouTube and X posts need a relay. The setting stays in this browser.</p>
    <p class="tip" id="youtubeRights"${youtube?'':' hidden'}>Import only YouTube videos you own or have rights to.</p>
    <label class="check"><input id="autoTranscribe" type="checkbox"${auto?' checked':''}> Transcribe in this browser after import</label>
    <p class="tip">If the video already has captions, Take One offers those as an SRT track instead of transcribing.</p>
    <div id="importProgress" hidden><progress id="importBar" max="1" value="0"></progress><p id="importStatus" role="status"></p></div>
    <p role="alert" class="dWarn" id="importError"></p>
    <footer>
      <button id="chooseFiles">Choose files</button>
      <button id="back">Cancel</button>
      <button class="primary" id="startUrlImport">Import link</button>
    </footer>`
}

export function captionOfferMarkup(captions){
  const first=captions[0]
  return `
    <p>This video already has captions${first?.name?' ('+first.name+')':''}. Add them as an SRT caption track, or transcribe the audio in this browser.</p>
    <footer>
      <button id="skipCaptions">Skip</button>
      <button id="transcribeInstead">Transcribe instead</button>
      <button class="primary" id="useCaptions">Use captions</button>
    </footer>`
}

export function transcribeOfferMarkup(){
  return `
    <p>The clip is in Media. Transcribe it in this browser now, or do that later from Transcribe.</p>
    <footer>
      <button id="skipTranscribe">Later</button>
      <button class="primary" id="transcribeNow">Transcribe now</button>
    </footer>`
}

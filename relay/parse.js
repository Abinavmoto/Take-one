// Shared URL parsing for the studio and the optional relay.
// Keep this file free of DOM and Worker APIs so Node can unit-test it.

const YOUTUBE_HOSTS=new Set([
  'youtube.com','www.youtube.com','m.youtube.com','music.youtube.com',
  'youtu.be','www.youtu.be','youtube-nocookie.com','www.youtube-nocookie.com'
])
const X_HOSTS=new Set([
  'x.com','www.x.com','mobile.x.com','twitter.com','www.twitter.com',
  'mobile.twitter.com','www.mobile.twitter.com'
])
const YOUTUBE_ID=/^[A-Za-z0-9_-]{11}$/
const MEDIA_EXT=/\.(mp4|m4v|webm|mov|mkv|ogv|mp3|wav|m4a|aac|flac|ogg|oga|opus|png|jpe?g|webp|gif|avif|bmp)(?:$|[?#])/i

export const SIZE_CAP=536870912

export function youtubeId(input){
  let url
  try{url=input instanceof URL?input:new URL(String(input))}
  catch{return null}
  const host=url.hostname.replace(/\.$/,'').toLowerCase()
  if(!YOUTUBE_HOSTS.has(host))return null
  if(host==='youtu.be'||host==='www.youtu.be'){
    const id=url.pathname.split('/').filter(Boolean)[0]||''
    return YOUTUBE_ID.test(id)?id:null
  }
  const parts=url.pathname.split('/').filter(Boolean)
  if(parts[0]==='shorts'||parts[0]==='embed'||parts[0]==='live'||parts[0]==='v'){
    const id=parts[1]||''
    return YOUTUBE_ID.test(id)?id:null
  }
  const v=url.searchParams.get('v')||''
  return YOUTUBE_ID.test(v)?v:null
}

export function xStatusId(input){
  let url
  try{url=input instanceof URL?input:new URL(String(input))}
  catch{return null}
  const host=url.hostname.replace(/\.$/,'').toLowerCase()
  if(!X_HOSTS.has(host))return null
  const parts=url.pathname.split('/').filter(Boolean)
  const status=parts.findIndex(p=>p==='status'||p==='statuses')
  if(status<0)return null
  const id=parts[status+1]||''
  return /^\d{1,20}$/.test(id)?id:null
}

export function classifyUrl(input){
  const raw=String(input||'').trim()
  if(!raw)return {kind:'invalid',url:raw,error:'Paste a YouTube, X or direct media link.'}
  let url
  try{url=new URL(raw)}
  catch{return {kind:'invalid',url:raw,error:'That link is not a valid URL.'}}
  if(url.protocol!=='http:'&&url.protocol!=='https:')
    return {kind:'invalid',url:raw,error:'Use an http or https link.'}
  const yt=youtubeId(url)
  if(yt)return {kind:'youtube',url:url.href,id:yt}
  const xid=xStatusId(url)
  if(xid)return {kind:'x',url:url.href,id:xid}
  return {kind:'direct',url:url.href,name:filenameFromUrl(url)}
}

export function filenameFromUrl(input,fallback='download'){
  try{
    const url=input instanceof URL?input:new URL(String(input), 'https://example.invalid')
    const base=decodeURIComponent(url.pathname.split('/').filter(Boolean).pop()||'')
    return base||fallback
  }catch{return fallback}
}

export function looksLikeMediaUrl(input){
  try{
    const url=new URL(String(input))
    return MEDIA_EXT.test(url.pathname) || MEDIA_EXT.test(url.href)
  }catch{return false}
}

export function syndicationToken(id){
  return ((Number(id)/1e15)*Math.PI).toString(36).replace(/(0+|\.)/g,'')
}

// Matches the extra query params X's embed widget started requiring in December 2026.
export function syndicationSignature(id){
  const text=String(id)
  let seed=9
  for(const c of text)seed=Math.imul(seed^c.charCodeAt(0),9**9)
  seed^=seed>>>9
  const rand=()=>{
    let h=(seed+=0x6d2b79f5)
    h=Math.imul(h^(h>>>15),h|1)
    h^=h+Math.imul(h^(h>>>7),h|61)
    return ((h^(h>>>14))>>>0)/2**32
  }
  const byte=()=>Math.floor(rand()*256)
  const range=(lo,hi)=>Number(((byte()*(hi-lo))/255+lo).toFixed(2))
  const params={}
  for(let i=0;i<range(4,10);i++){
    const name=rand().toString(36).slice(2,8)
    const digits=String(Number(text)*byte()).slice(-range(7,15)).split('e')[0]||'-1'
    const reversed=[...digits].reverse().join('').replace(/0/g,'')
    params[name]=(Number(reversed)*Math.PI).toString(36).replace('.','8')
  }
  return params
}

export function syndicationUrl(id){
  const url=new URL('https://cdn.syndication.twimg.com/tweet-result')
  url.searchParams.set('id',String(id))
  url.searchParams.set('lang','en')
  url.searchParams.set('token',syndicationToken(id))
  for(const [name,value] of Object.entries(syndicationSignature(id)))url.searchParams.set(name,value)
  return url.href
}

export function bestMp4Variant(variants){
  const mp4=(variants||[]).filter(v=>{
    const type=String(v.content_type||v.contentType||v.type||'').toLowerCase()
    const href=String(v.url||'')
    return href && (type.includes('mp4')||/\.mp4(?:$|\?)/i.test(href)) && !type.includes('mpegurl')
  })
  mp4.sort((a,b)=>(Number(b.bitrate)||0)-(Number(a.bitrate)||0))
  return mp4[0]||null
}

export function hostAllowed(hostname,allowlist){
  const host=String(hostname||'').replace(/\.$/,'').toLowerCase()
  if(!host)return false
  return allowlist.some(rule=>{
    const item=String(rule).toLowerCase()
    if(item.startsWith('*.')){
      const suffix=item.slice(1)
      return host.endsWith(suffix) && host.length>suffix.length
    }
    return host===item
  })
}

export const RELAY_HOSTS=[
  'video.twimg.com',
  '*.twimg.com',
  '*.googlevideo.com',
  'googlevideo.com',
  'www.youtube.com',
  'youtube.com',
  'm.youtube.com',
  'www.youtube-nocookie.com'
]

export function mediaHostAllowed(input,extra=[]){
  try{
    const url=input instanceof URL?input:new URL(String(input))
    if(url.protocol!=='https:'&&url.protocol!=='http:')return false
    return hostAllowed(url.hostname,[...RELAY_HOSTS,...extra])
  }catch{return false}
}

export function originAllowed(origin,allowed){
  if(!origin)return false
  let url
  try{url=new URL(origin)}
  catch{return false}
  if(url.protocol!=='http:'&&url.protocol!=='https:')return false
  if(url.hostname==='127.0.0.1'||url.hostname==='localhost')return true
  return allowed.includes(url.origin)
}

export function xmlCaptionsToSrt(xml){
  const text=String(xml||'')
  const cues=[]
  const push=(startMs,durMs,body)=>{
    const clean=decodeXml(body).replace(/<[^>]+>/g,'').replace(/\s+/g,' ').trim()
    if(!clean)return
    const start=Math.max(0,Number(startMs)||0)
    const end=start+Math.max(1,Number(durMs)||0)
    cues.push({start,end,text:clean})
  }
  for(const m of text.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/gi)){
    const attrs=m[1]
    const t=attr(attrs,'t')??attr(attrs,'start')
    const d=attr(attrs,'d')??attr(attrs,'dur')
    if(t==null)continue
    push(Number(t),d==null?2000:Number(d),m[2])
  }
  if(!cues.length){
    for(const m of text.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/gi)){
      const start=Number(attr(m[1],'start')||0)*1000
      const dur=Number(attr(m[1],'dur')||2)*1000
      push(start,dur,m[2])
    }
  }
  return cues.map((c,i)=>`${i+1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join('\n')
}

function attr(source,name){
  const m=String(source).match(new RegExp('\\b'+name+'="([^"]*)"','i'))
  return m?m[1]:null
}
function decodeXml(value){
  return String(value)
    .replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>')
    .replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&apos;/g,"'")
    .replace(/&#(\d+);/g,(_,n)=>String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi,(_,n)=>String.fromCharCode(parseInt(n,16)))
}
function srtTime(ms){
  const t=Math.max(0,Math.round(ms))
  const h=Math.floor(t/3600000)
  const m=Math.floor(t%3600000/60000)
  const s=Math.floor(t%60000/1000)
  const f=t%1000
  return [h,m,s].map(n=>String(n).padStart(2,'0')).join(':')+','+String(f).padStart(3,'0')
}

export function youtubePlayabilityError(status){
  const state=String(status?.status||'')
  const reason=String(status?.reason||status?.messages?.[0]||'')
  const blob=(state+' '+reason).toLowerCase()
  if(!state||state==='OK')return null
  if(/age|confirm your age|inappropriate/.test(blob) || status?.desktopLegacyAgeGateReason)
    return {code:'age_gated',error:'This video is age-gated, so it cannot be imported here.'}
  if(/private/.test(blob))
    return {code:'private',error:'This video is private.'}
  if(/removed|unavailable|does not exist|not available|copyright|terminated/.test(blob) || state==='ERROR')
    return {code:'removed',error:'This video was removed or is unavailable.'}
  if(state==='LOGIN_REQUIRED')
    return {code:'age_gated',error:'This video is age-gated or requires a sign-in, so it cannot be imported here.'}
  if(state==='UNPLAYABLE'||state==='LIVE_STREAM_OFFLINE')
    return {code:'removed',error:reason||'This video cannot be played or imported.'}
  return {code:'removed',error:reason||'This video cannot be imported.'}
}

export function xPostError(payload,httpStatus){
  if(httpStatus===404)return {code:'removed',error:'This post was removed or is unavailable.'}
  if(!payload||typeof payload!=='object')return {code:'removed',error:'This post was removed or is unavailable.'}
  if(payload.__typename==='TweetTombstone'||payload.tombstone)
    return {code:'private',error:'This post is private or unavailable.'}
  const text=JSON.stringify(payload).toLowerCase()
  if(/protected|not authorized|private/.test(text) && !payload.mediaDetails && !payload.video)
    return {code:'private',error:'This post is private.'}
  return null
}

export function pickYoutubeFormat(streaming){
  const muxed=[...(streaming?.formats||[])].filter(f=>f.url && /mp4/i.test(f.mimeType||'') && (f.audioQuality||f.audioChannels||f.itag===18||f.itag===22))
  muxed.sort((a,b)=>(b.height||0)-(a.height||0) || (b.bitrate||0)-(a.bitrate||0))
  if(muxed[0])return muxed[0]
  const anyMuxed=[...(streaming?.formats||[])].filter(f=>f.url && /video\//.test(f.mimeType||''))
  anyMuxed.sort((a,b)=>(b.height||0)-(a.height||0))
  if(anyMuxed[0])return anyMuxed[0]
  const adaptive=[...(streaming?.adaptiveFormats||[])].filter(f=>f.url && /video\/mp4/.test(f.mimeType||''))
  adaptive.sort((a,b)=>(b.height||0)-(a.height||0) || (b.bitrate||0)-(a.bitrate||0))
  return adaptive[0]||null
}

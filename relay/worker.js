import {
  SIZE_CAP,classifyUrl,syndicationUrl,bestMp4Variant,originAllowed,mediaHostAllowed,
  xmlCaptionsToSrt,youtubePlayabilityError,xPostError,pickYoutubeFormat,filenameFromUrl
} from './parse.js'

const DEFAULT_ORIGINS=['https://abinavmoto.github.io']
const UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const EMBED_ORIGIN='https://platform.twitter.com'
const INNERTUBE='https://www.youtube.com/youtubei/v1/player?prettyPrint=false'
const CLIENTS=[
  {clientName:'ANDROID',clientVersion:'20.10.38',clientId:'3',extra:{androidSdkVersion:30}},
  {clientName:'IOS',clientVersion:'20.10.4',clientId:'5',extra:{deviceMake:'Apple',deviceModel:'iPhone16,2'}},
  {clientName:'WEB',clientVersion:'2.20241218.01.00',clientId:'1',extra:{}}
]
const GUEST_BEARER='Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA'
const GRAPHQL_IDS=['V3vfsYzNEyD9tsf4xoFRgw','0hWvDhmW8YQ-S_ib3azIrw','2ICDjqPd81tulZcYrtpTuQ']

function allowedOrigins(env){
  const extra=String(env?.ALLOWED_ORIGINS||'').split(',').map(s=>s.trim()).filter(Boolean)
  return [...DEFAULT_ORIGINS,...extra]
}
function corsHeaders(origin,env){
  const allow=originAllowed(origin,allowedOrigins(env))?origin:'null'
  return {
    'Access-Control-Allow-Origin':allow,
    'Access-Control-Allow-Methods':'GET,HEAD,OPTIONS',
    'Access-Control-Allow-Headers':'Content-Type,Range',
    'Access-Control-Expose-Headers':'Content-Length,Content-Range,Accept-Ranges,Content-Type,Content-Disposition',
    'Access-Control-Max-Age':'86400',
    'Vary':'Origin'
  }
}
function json(data,status,origin,env){
  return new Response(JSON.stringify(data),{
    status,headers:{...corsHeaders(origin,env),'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}
  })
}
function fail(code,error,status,origin,env){
  return json({ok:false,code,error},status,origin,env)
}

export async function handleRequest(request,env={}){
  const origin=request.headers.get('Origin')||''
  if(request.method==='OPTIONS'){
    if(origin && !originAllowed(origin,allowedOrigins(env)))
      return new Response(null,{status:403,headers:corsHeaders(origin,env)})
    return new Response(null,{status:204,headers:corsHeaders(origin,env)})
  }
  if(request.method!=='GET'&&request.method!=='HEAD')
    return fail('method','Use GET.',405,origin,env)
  if(origin && !originAllowed(origin,allowedOrigins(env)))
    return fail('origin','This relay only serves the Take One studio origin.',403,origin,env)
  if(!origin && env.REQUIRE_ORIGIN!=='0')
    return fail('origin','This relay only serves the Take One studio origin.',403,origin,env)

  const url=new URL(request.url)
  try{
    if(url.pathname==='/'||url.pathname==='/health')
      return json({ok:true,service:'takeone-relay'},200,origin,env)
    if(url.pathname==='/resolve')
      return json(await resolveLink(url.searchParams.get('url')||'',env),200,origin,env)
    if(url.pathname==='/media')
      return proxyMedia(request,url.searchParams.get('url')||'',origin,env)
    if(url.pathname==='/captions')
      return proxyCaptions(url.searchParams.get('url')||'',origin,env)
    return fail('not_found','Unknown relay path.',404,origin,env)
  }catch(error){
    const code=error.code||'relay'
    const status=code==='too_large'?413:code==='private'||code==='age_gated'?403:code==='removed'||code==='no_video'?404:502
    return fail(code,error.message||'The relay could not import that link.',status,origin,env)
  }
}

export default {fetch:handleRequest}

async function resolveLink(input,env){
  const parsed=classifyUrl(input)
  if(parsed.kind==='invalid')throw Object.assign(Error(parsed.error),{code:'invalid'})
  if(parsed.kind==='youtube')return resolveYoutube(parsed,env)
  if(parsed.kind==='x')return resolveX(parsed,env)
  return resolveDirect(parsed,env)
}

async function resolveDirect(parsed,env){
  const target=new URL(parsed.url)
  const local=target.hostname==='127.0.0.1'||target.hostname==='localhost'
  const extra=local && env.ALLOW_LOCAL_MEDIA==='1'?[target.hostname]:[]
  if(!mediaHostAllowed(target,extra))
    throw Object.assign(Error('The relay only proxies X, YouTube and caption hosts.'),{code:'host'})
  return {
    ok:true,kind:'direct',id:null,title:parsed.name,filename:parsed.name,
    media:{url:parsed.url,proxy:true},captions:[]
  }
}

async function resolveX(parsed){
  let tweet
  try{tweet=await fetchSyndication(parsed.id)}
  catch(error){
    tweet=await fetchGuestTweet(parsed.id).catch(()=>{throw error})
  }
  const blocked=xPostError(tweet,tweet?200:404)
  if(blocked)throw Object.assign(Error(blocked.error),{code:blocked.code})
  const media=tweet.mediaDetails||tweet.extended_entities?.media||[]
  const videos=media.filter(m=>m.type==='video'||m.type==='animated_gif'||m.video_info)
  const chosen=videos[0]
  const variants=chosen?.video_info?.variants || tweet.video?.variants || []
  const best=bestMp4Variant(variants)
  if(!best)throw Object.assign(Error('This post has no video.'),{code:'no_video'})
  const user=tweet.user?.screen_name || tweet.user?.name || 'x'
  const filename=`${user}-${parsed.id}.mp4`
  return {
    ok:true,kind:'x',id:parsed.id,
    title:tweet.text||filename,filename,
    media:{url:best.url,bitrate:best.bitrate||null,contentType:'video/mp4'},
    captions:[]
  }
}

async function fetchSyndication(id){
  const response=await fetch(syndicationUrl(id),{
    headers:{'User-Agent':UA,Accept:'application/json',Origin:EMBED_ORIGIN,Referer:EMBED_ORIGIN+'/'}
  })
  if(response.status===404)throw Object.assign(Error('This post was removed or is unavailable.'),{code:'removed'})
  if(!response.ok)throw Object.assign(Error('X refused the post lookup.'),{code:'relay'})
  const data=await response.json()
  const blocked=xPostError(data,response.status)
  if(blocked)throw Object.assign(Error(blocked.error),{code:blocked.code})
  return data
}

async function fetchGuestTweet(id){
  const activate=await fetch('https://api.twitter.com/1.1/guest/activate.json',{
    method:'POST',headers:{Authorization:GUEST_BEARER,'User-Agent':UA}
  })
  if(!activate.ok)throw Object.assign(Error('X refused the post lookup.'),{code:'relay'})
  const guest=(await activate.json()).guest_token
  const variables=encodeURIComponent(JSON.stringify({tweetId:String(id),withCommunity:false,includePromotedContent:false,withVoice:false}))
  const features=encodeURIComponent(JSON.stringify({
    responsive_web_graphql_exclude_directive_enabled:true,
    verified_phone_label_enabled:false,
    responsive_web_graphql_skip_user_profile_image_extensions_enabled:false,
    responsive_web_graphql_timeline_navigation_enabled:true,
    view_counts_everywhere_api_enabled:true,
    longform_notetweets_consumption_enabled:true
  }))
  let last
  for(const qid of GRAPHQL_IDS){
    const response=await fetch(`https://x.com/i/api/graphql/${qid}/TweetResultByRestId?variables=${variables}&features=${features}`,{
      headers:{Authorization:GUEST_BEARER,'x-guest-token':guest,'User-Agent':UA}
    })
    last=response
    if(!response.ok)continue
    const data=await response.json()
    const result=data?.data?.tweetResult?.result
    if(!result)continue
    if(result.__typename==='TweetTombstone'||result.__typename==='TweetUnavailable'){
      const reason=String(result.reason||result.__typename)
      if(/protected|private/i.test(reason))throw Object.assign(Error('This post is private.'),{code:'private'})
      throw Object.assign(Error('This post was removed or is unavailable.'),{code:'removed'})
    }
    const tweet=result.tweet||result
    const legacy=tweet.legacy||{}
    return {
      __typename:'Tweet',
      text:legacy.full_text||legacy.text||'',
      user:{screen_name:tweet.core?.user_results?.result?.legacy?.screen_name},
      mediaDetails:legacy.extended_entities?.media||legacy.entities?.media||[]
    }
  }
  throw Object.assign(Error(last?.status===404?'This post was removed or is unavailable.':'X refused the post lookup.'),{code:last?.status===404?'removed':'relay'})
}

async function resolveYoutube(parsed){
  let lastError
  for(const client of CLIENTS){
    try{
      const player=await innertube(parsed.id,client)
      const blocked=youtubePlayabilityError(player.playabilityStatus)
      if(blocked)throw Object.assign(Error(blocked.error),{code:blocked.code})
      const format=pickYoutubeFormat(player.streamingData)
      if(!format?.url){
        lastError=Object.assign(Error('YouTube did not return a downloadable MP4. The player API may have changed.'),{code:'youtube'})
        continue
      }
      const length=Number(format.contentLength||0)
      if(length>SIZE_CAP)throw Object.assign(Error('This file is too large. Import a file under 512 MiB.'),{code:'too_large'})
      const title=player.videoDetails?.title || parsed.id
      const captions=captionTracks(player).map(track=>({
        lang:track.languageCode,name:track.name?.simpleText || track.name?.runs?.[0]?.text || track.languageCode,
        url:track.baseUrl,kind:track.kind||'manual'
      }))
      return {
        ok:true,kind:'youtube',id:parsed.id,title,
        filename:safeName(title)+'.mp4',
        media:{url:format.url,contentType:format.mimeType||'video/mp4',bytes:length||null,quality:format.qualityLabel||null},
        captions
      }
    }catch(error){
      if(error.code==='private'||error.code==='age_gated'||error.code==='removed'||error.code==='too_large')throw error
      lastError=error
    }
  }
  throw lastError || Object.assign(Error('YouTube did not return a downloadable video.'),{code:'youtube'})
}

async function innertube(videoId,client){
  const response=await fetch(INNERTUBE,{
    method:'POST',
    headers:{
      'Content-Type':'application/json',
      'User-Agent':UA,
      'X-Youtube-Client-Name':client.clientId,
      'X-Youtube-Client-Version':client.clientVersion
    },
    body:JSON.stringify({
      videoId,
      context:{client:{clientName:client.clientName,clientVersion:client.clientVersion,hl:'en',gl:'US',...client.extra}},
      contentCheckOk:true,
      racyCheckOk:true
    })
  })
  if(!response.ok)throw Object.assign(Error('YouTube refused the player lookup.'),{code:'youtube'})
  return response.json()
}

function captionTracks(player){
  return player?.captions?.playerCaptionsTracklistRenderer?.captionTracks || []
}

async function proxyMedia(request,target,origin,env){
  let media
  try{media=new URL(target)}
  catch{return fail('invalid','Give a media URL to proxy.',400,origin,env)}
  const extra=[]
  if(media.hostname==='127.0.0.1'||media.hostname==='localhost')extra.push(media.hostname)
  if(!mediaHostAllowed(media,extra) && !extra.length)
    return fail('host','The relay only proxies X and YouTube media hosts.',403,origin,env)
  if(extra.length && env.ALLOW_LOCAL_MEDIA!=='1')
    return fail('host','The relay only proxies X and YouTube media hosts.',403,origin,env)
  const headers={'User-Agent':UA,Accept:'*/*'}
  const range=request.headers.get('Range')
  if(range)headers.Range=range
  if(/googlevideo\.com$/.test(media.hostname) || media.hostname.endsWith('.googlevideo.com'))
    headers.Referer='https://www.youtube.com/'
  const upstream=await fetch(media.href,{headers,redirect:'follow'})
  const length=Number(upstream.headers.get('Content-Length')||0)
  if(length>SIZE_CAP)return fail('too_large','This file is too large. Import a file under 512 MiB.',413,origin,env)
  const out=new Headers(corsHeaders(origin,env))
  for(const name of ['Content-Type','Content-Length','Content-Range','Accept-Ranges','Last-Modified','ETag']){
    const value=upstream.headers.get(name)
    if(value)out.set(name,value)
  }
  const filename=filenameFromUrl(media,'video.mp4')
  out.set('Content-Disposition','inline; filename="'+filename.replace(/"/g,'')+'"')
  out.set('Cache-Control','no-store')
  return new Response(request.method==='HEAD'?null:upstream.body,{status:upstream.status,headers:out})
}

async function proxyCaptions(target,origin,env){
  let caption
  try{caption=new URL(target)}
  catch{return fail('invalid','Give a caption URL.',400,origin,env)}
  if(!/(^|\.)youtube\.com$/.test(caption.hostname) && caption.hostname!=='127.0.0.1' && caption.hostname!=='localhost')
    return fail('host','The relay only fetches YouTube captions.',403,origin,env)
  if((caption.hostname==='127.0.0.1'||caption.hostname==='localhost') && env.ALLOW_LOCAL_MEDIA!=='1')
    return fail('host','The relay only fetches YouTube captions.',403,origin,env)
  const response=await fetch(caption.href,{headers:{'User-Agent':UA,Accept:'*/*'}})
  if(!response.ok)return fail('removed','Captions for this video are unavailable.',404,origin,env)
  const xml=await response.text()
  const srt=xmlCaptionsToSrt(xml)
  if(!srt.trim())return fail('no_video','This video has no usable captions.',404,origin,env)
  return new Response(srt,{status:200,headers:{...corsHeaders(origin,env),'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}})
}

function safeName(value){
  return String(value||'video').replace(/[^\w.\-]+/g,'_').replace(/^_+|_+$/g,'').slice(0,80)||'video'
}

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  classifyUrl,youtubeId,xStatusId,bestMp4Variant,syndicationToken,syndicationSignature,
  syndicationUrl,xmlCaptionsToSrt,originAllowed,mediaHostAllowed,youtubePlayabilityError
} from './parse.js'

test('YouTube watch, short and youtu.be links parse to the same id',()=>{
  const id='dQw4w9WgXcQ'
  assert.equal(youtubeId('https://www.youtube.com/watch?v='+id+'&t=12'),id)
  assert.equal(youtubeId('https://youtube.com/watch?v='+id),id)
  assert.equal(youtubeId('https://m.youtube.com/watch?v='+id),id)
  assert.equal(youtubeId('https://youtu.be/'+id+'?si=abc'),id)
  assert.equal(youtubeId('https://www.youtube.com/shorts/'+id),id)
  assert.equal(youtubeId('https://www.youtube.com/embed/'+id),id)
  assert.equal(classifyUrl('https://youtu.be/'+id).kind,'youtube')
  assert.equal(classifyUrl('https://www.youtube.com/shorts/'+id).id,id)
  assert.equal(youtubeId('https://www.youtube.com/watch?v=short'),null)
  assert.equal(classifyUrl('https://example.com/watch?v='+id).kind,'direct')
})

test('X and Twitter status URLs parse, including video suffixes',()=>{
  const id='2131794819584491979'
  assert.equal(xStatusId('https://x.com/SpaceX/status/'+id),id)
  assert.equal(xStatusId('https://twitter.com/SpaceX/status/'+id),id)
  assert.equal(xStatusId('https://mobile.twitter.com/SpaceX/status/'+id+'/video/1'),id)
  assert.equal(xStatusId('https://www.x.com/i/status/'+id),id)
  assert.equal(xStatusId('https://x.com/SpaceX/status/'+id+'?s=20'),id)
  assert.equal(classifyUrl('https://x.com/SpaceX/status/'+id).kind,'x')
  assert.equal(xStatusId('https://x.com/SpaceX'),null)
  assert.equal(classifyUrl('https://example.com/status/'+id).kind,'direct')
})

test('best MP4 variant prefers the highest bitrate file',()=>{
  const best=bestMp4Variant([
    {content_type:'application/x-mpegURL',url:'https://video.twimg.com/a.m3u8'},
    {content_type:'video/mp4',bitrate:256000,url:'https://video.twimg.com/low.mp4'},
    {content_type:'video/mp4',bitrate:2176000,url:'https://video.twimg.com/high.mp4'},
    {content_type:'video/mp4',bitrate:832000,url:'https://video.twimg.com/mid.mp4'}
  ])
  assert.equal(best.url,'https://video.twimg.com/high.mp4')
  assert.equal(bestMp4Variant([{content_type:'application/x-mpegURL',url:'https://video.twimg.com/a.m3u8'}]),null)
})

test('syndication token and signature are stable for a post id',()=>{
  assert.equal(syndicationToken('20'),'6dq1a2xwd93')
  const first=syndicationSignature('20')
  const second=syndicationSignature('20')
  assert.deepEqual(first,second)
  assert.ok(Object.keys(first).length>=4)
  const href=syndicationUrl('20')
  assert.match(href,/cdn\.syndication\.twimg\.com\/tweet-result\?id=20/)
  assert.match(href,/token=6dq1a2xwd93/)
})

test('relay origin and host locks reject unrelated sites',()=>{
  assert.equal(originAllowed('https://abinavmoto.github.io',['https://abinavmoto.github.io']),true)
  assert.equal(originAllowed('http://127.0.0.1:8765',['https://abinavmoto.github.io']),true)
  assert.equal(originAllowed('https://evil.example',['https://abinavmoto.github.io']),false)
  assert.equal(mediaHostAllowed('https://video.twimg.com/a.mp4'),true)
  assert.equal(mediaHostAllowed('https://rr5---sn-ojn4v5-5p.googlevideo.com/videoplayback'),true)
  assert.equal(mediaHostAllowed('https://example.com/movie.mp4'),false)
})

test('caption XML converts to SRT and playability maps to import errors',()=>{
  const srt=xmlCaptionsToSrt('<timedtext><body><p t="1360" d="1680">Hello &amp; welcome</p></body></timedtext>')
  assert.match(srt,/00:00:01,360 --> 00:00:03,040/)
  assert.match(srt,/Hello & welcome/)
  assert.equal(youtubePlayabilityError({status:'OK'}),null)
  assert.equal(youtubePlayabilityError({status:'LOGIN_REQUIRED',reason:'Sign in to confirm your age'}).code,'age_gated')
  assert.equal(youtubePlayabilityError({status:'ERROR',reason:'This video is private'}).code,'private')
  assert.equal(youtubePlayabilityError({status:'ERROR',reason:'Video unavailable'}).code,'removed')
})

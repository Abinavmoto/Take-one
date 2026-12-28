import test from 'node:test'
import assert from 'node:assert/strict'
import {handleRequest} from './worker.js'

function req(path,{origin='https://abinavmoto.github.io',method='GET'}={}){
  return new Request('https://relay.example'+path,{method,headers:origin?{Origin:origin}:{}})
}

test('relay answers health for the studio origin and rejects others',async()=>{
  const ok=await handleRequest(req('/health'),{ALLOWED_ORIGINS:'https://abinavmoto.github.io'})
  assert.equal(ok.status,200)
  assert.equal(ok.headers.get('Access-Control-Allow-Origin'),'https://abinavmoto.github.io')
  const blocked=await handleRequest(req('/health',{origin:'https://evil.example'}),{ALLOWED_ORIGINS:'https://abinavmoto.github.io'})
  assert.equal(blocked.status,403)
  const missing=await handleRequest(req('/health',{origin:''}),{ALLOWED_ORIGINS:'https://abinavmoto.github.io'})
  assert.equal(missing.status,403)
})

test('relay refuses to proxy an unrelated host',async()=>{
  const response=await handleRequest(req('/media?url='+encodeURIComponent('https://example.com/movie.mp4')))
  assert.equal(response.status,403)
  const body=await response.json()
  assert.equal(body.code,'host')
})

test('direct classify of a local file URL is accepted only when local media is enabled',async()=>{
  const local='http://127.0.0.1:9/clip.mp4'
  const denied=await handleRequest(req('/resolve?url='+encodeURIComponent(local)))
  const deniedBody=await denied.json()
  assert.equal(deniedBody.ok,false)
  const allowed=await handleRequest(req('/resolve?url='+encodeURIComponent(local)),{ALLOW_LOCAL_MEDIA:'1'})
  const body=await allowed.json()
  assert.equal(body.ok,true)
  assert.equal(body.kind,'direct')
})

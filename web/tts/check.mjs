import assert from 'node:assert/strict'
import {splitPhrases,encodeWav,ttsPack,ttsVoices} from '../../docs/studio/tts-engine.js'

const phrases=splitPhrases('Take One speaks a short line. Captions follow each phrase! Ready?')
assert.deepEqual(phrases,[
  'Take One speaks a short line.',
  'Captions follow each phrase!',
  'Ready?'
])
assert.deepEqual(splitPhrases('  \n'),[])
const long='Word '.repeat(80).trim()+'.'
assert.ok(splitPhrases(long).every(p=>p.length<=220))
assert.equal(ttsVoices[0].id,'af_heart')
assert.ok(ttsPack.firstUseBytes>110000000&&ttsPack.firstUseBytes<120000000)

const wav=encodeWav(Float32Array.of(0,0.5,-0.5),24000)
const bytes=new Uint8Array(await wav.arrayBuffer())
assert.equal(String.fromCharCode(...bytes.slice(0,4)),'RIFF')
assert.equal(String.fromCharCode(...bytes.slice(8,12)),'WAVE')
assert.equal(bytes.length,44+6)
console.log('PASS phrase split, wav header, pack size')

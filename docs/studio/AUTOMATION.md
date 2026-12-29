# Studio automation API

Take One Studio exposes a small scripting API on `window.takeone` so a headless browser can edit and export without clicking the inspector. Every call is async, waits for the studio when needed, and uses the same import, undo and export paths as the UI. Failures reject with an `Error`; they are not limited to the toast.

`takeone.version` is the API version (`1.1.0`). `takeone.ready` resolves when the editor has finished starting.

Open the studio over HTTP, for example `python3 -m http.server 8000 --bind 127.0.0.1` and `http://127.0.0.1:8000/docs/studio/`.

## Calls

| Call | Result |
| --- | --- |
| `await takeone.ready` | Studio is ready |
| `await takeone.getProject()` | Current project JSON |
| `await takeone.loadProject(json)` | Replace the timeline from a version 1 project object or string |
| `await takeone.blankProject()` | Empty version 1 project JSON |
| `await takeone.importFile(source, {name}?)` | Import like the file picker. `source` is a URL, `Blob`/`File`, or `{data, name}` / `ArrayBuffer` with a filename. Returns `mediaId`, `clipId`, `kind`, `parts` |
| `await takeone.importUrl(url, opts?)` | Paste-a-link import. Accepts a YouTube watch, `youtu.be` or Shorts URL, an X or Twitter post URL, or a direct media URL. `opts.relayUrl` overrides the saved relay. `opts.transcribe` opens Transcribe after import. `opts.applyCaptions` defaults to true when the platform has captions. Returns the same ids as `importFile`, plus `captions` and `via` |
| `await takeone.addClip({track, time, mediaId, duration, text, …})` | Place a clip. `time` is seconds. `track` is a name, id or index |
| `await takeone.updateClip(clipId, {x, y, scale, text, duration, …})` | Change clip properties. Animated properties write a key at the playhead when the clip already has keys |
| `await takeone.setKeyframes(clipId, [{time, orbit, tilt, zoom, x, y, opacity, …}])` | Add keys. `time` is timeline seconds |
| `await takeone.parts(modelClipId)` | Named parts from `mesh.parts` |
| `await takeone.addCallout(modelClipId, {part, text, time, duration})` | Add a part callout on a Motion track, same as Inspector → Part callouts |
| `await takeone.export({short, mode, audio, download, onProgress})` | Render an MP4. Resolves with `blob`, `arrayBuffer`, `progress`, duration and stream info |
| `await takeone.speakScript(script, {voice, captions}?)` | Speak a script locally, place the WAV on the timeline, and add phrase-timed captions unless `captions` is false |
| `await takeone.transcribe(clipId, {language, apply}?)` | Transcribe an imported audio or video clip locally. Adds editable caption clips unless `apply` is false |

Export defaults match the panel: 1080p, Compact (`compact`) and AAC-LC, the X-ready choice. `short` is 360, 720 or 1080. `mode` is `compact`, `balanced` or `blood`. The optional [local native encoder](NATIVE.md) also accepts `native` and `native-compressed` for timelines up to 60 seconds; it rejects if the local helper is unavailable. `download: true` also saves the file. `onProgress({processed, frames, size, elapsed})` runs in the page.

Project JSON stores clip ids and media ids, not the original files. Import media again after `loadProject` unless those assets are already in the page.

Long interview recordings still belong in Interviews. A modal left open by the UI blocks import, load and new clips until it is closed.

## Playwright example

This opens the studio, loads a blank project, imports a named-part OBJ and a short WAV, adds camera keys and a callout, then writes the MP4.

```js
import {chromium} from 'playwright'
import {writeFileSync} from 'node:fs'

const studio = process.env.STUDIO_URL || 'http://127.0.0.1:8000/docs/studio/'
const obj = `# two named parts
o Base
v -1 -1 1
v 1 -1 1
v 1 1 1
v -1 1 1
v -1 -1 -1
v 1 -1 -1
v 1 1 -1
v -1 1 -1
f 1 2 3 4
f 5 8 7 6
f 1 5 6 2
f 4 3 7 8
f 1 4 8 5
f 2 6 7 3
o Gripper
v 2.2 -0.4 0.4
v 3.0 -0.4 0.4
v 3.0 0.4 0.4
v 2.2 0.4 0.4
v 2.2 -0.4 -0.4
v 3.0 -0.4 -0.4
v 3.0 0.4 -0.4
v 2.2 0.4 -0.4
f 9 10 11 12
f 13 16 15 14
f 9 13 14 10
f 12 11 15 16
f 9 12 16 13
f 10 14 15 11
`

function wavTone(seconds = 2, rate = 48000) {
  const n = Math.round(seconds * rate), data = Buffer.alloc(44 + n * 2)
  data.write('RIFF', 0); data.writeUInt32LE(36 + n * 2, 4); data.write('WAVE', 8)
  data.write('fmt ', 12); data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20)
  data.writeUInt16LE(1, 22); data.writeUInt32LE(rate, 24); data.writeUInt32LE(rate * 2, 28)
  data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34); data.write('data', 36)
  data.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(Math.sin(i * 0.05) * 8000), 44 + i * 2)
  return data
}

const browser = await chromium.launch({headless: true})
const page = await browser.newPage()
await page.goto(studio)
await page.waitForFunction(() => window.takeone)
const movie = await page.evaluate(async ({obj, wav}) => {
  const api = window.takeone
  await api.ready
  const blank = await api.blankProject()
  blank.name = 'Arm explainer'
  await api.loadProject(blank)
  const model = await api.importFile({data: new TextEncoder().encode(obj).buffer, name: 'arm.obj'})
  await api.importFile({data: Uint8Array.from(atob(wav), c => c.charCodeAt(0)).buffer, name: 'tone.wav'})
  await api.updateClip(model.clipId, {duration: 2})
  await api.setKeyframes(model.clipId, [
    {time: 0, orbit: -40, tilt: 12, zoom: 1, x: 0, y: 0},
    {time: 1.9, orbit: 35, tilt: 6, zoom: 1.15, x: 4, y: -2}
  ])
  await api.addCallout(model.clipId, {part: 'Gripper', text: 'Gripper', time: 0, duration: 2})
  const result = await api.export({
    short: 360, mode: 'compact', audio: 'aac',
    onProgress: p => console.log(p.processed + '/' + p.frames)
  })
  const bytes = new Uint8Array(result.arrayBuffer)
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return {mp4: btoa(binary), frames: result.frames, audio: result.audio, version: api.version}
}, {obj, wav: wavTone().toString('base64')})

writeFileSync('arm-explainer.mp4', Buffer.from(movie.mp4, 'base64'))
await browser.close()
```

Serve the repository root first, then run the script. Compact export needs a browser H.264 encoder. AAC is written even when the timeline is silent; the WAV keeps a real soundtrack in the file.

## Check

```sh
CHROMIUM=/path/to/chrome python3 tests/web/automation.py
```

The test runs the same sequence in headless Chrome and uses ffprobe to confirm H.264, AAC and duration.

## Limits

The API covers project load, import, clips, keys, part callouts, local voice-over, local transcription and MP4 export. It does not drive recording, Interviews or the 3D designer. `importUrl` can open Transcribe when `opts.transcribe` is true. Direct media URLs follow the browser CORS rules. YouTube and X posts need a relay URL saved in the studio or passed as `opts.relayUrl`. `loadProject` does not embed media bytes. Export still uses the studio renderer, so a missing encoder or a movie over the in-memory download limit rejects with the same message as the export panel. The first `speakScript` or `transcribe` call downloads the matching speech pack; later calls reuse the cache.

For native modes, nativeTransport also reports cachedGroups and cachedFrames from the local server’s bounded in-memory group cache. A digest lookup hit skips uploading the raw group and native encoding; browser composition and SHA-256 hashing still run. The stats include lookupGroups and lookupHits.

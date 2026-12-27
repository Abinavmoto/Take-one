import {readFile} from 'node:fs/promises'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createScorer, rankEvidence} from '../../docs/studio/score.js'

const bytes = await readFile(new URL('../../docs/studio/blood-director.wasm', import.meta.url))
const {module, instance} = await WebAssembly.instantiate(bytes)
const raw = instance.exports.rank_evidence
const js = createScorer()
const wasm = createScorer(raw)
function check(voice, motion, detail, exposure, change, mode) {
  const row = {voice, motion, detail, exposure, change, mode}
  const args = Object.values(row)
  const sum = rankEvidence(...args)
  assert.equal(raw(...args.map(BigInt)), BigInt(sum))
  assert.equal(wasm(row), js(row))
  assert.equal(wasm(row), Math.round(sum / 100))
  assert.ok(sum >= 0 && sum <= 100000)
}

test('Freestanding Blood module agrees on the full 5-level feature grid, 12,500 cases', () => {
  assert.deepEqual(WebAssembly.Module.imports(module), [])
  const grid = [0, 1, 500, 999, 1000]
  for (const mode of [0, 1, 2, 3])
    for (const v of grid) for (const m of grid) for (const d of grid)
      for (const e of grid) for (const c of grid) check(v, m, d, e, c, mode)
})

test('Seeded integer features agree before rounding, 10,000 cases', () => {
  let seed = 42
  const next = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed % 1001
  }
  for (let i = 0; i < 10000; i++) check(next(), next(), next(), next(), next(), i % 4)
})

test('Mode changes ranking, modest change wins and blank frames score zero', () => {
  const speaker = {voice: 980, motion: 90, detail: 590, exposure: 840}
  const action = {voice: 140, motion: 930, detail: 660, exposure: 810}
  const detail = {voice: 130, motion: 45, detail: 975, exposure: 750}
  for (const [mode, row] of [[1, speaker], [2, action], [3, detail]]) {
    for (const other of [speaker, action, detail]) {
      if (row !== other) assert.ok(wasm({...row, mode}) > wasm({...other, mode}))
    }
    assert.equal(wasm({mode}), 0)
    assert.ok(wasm({...row, mode, change:500}) > wasm({...row, mode, change:1000}))
  }
  assert.equal(wasm({voice: Infinity, exposure: NaN, detail: -1}), 0)
  assert.equal(wasm({motion: 9999, mode: 99}), 180)
})

test('Browser loader selects Blood, caches it and falls back when the resource is missing', async () => {
  const previous = globalThis.fetch
  try {
    let hits = 0
    globalThis.fetch = async () => { hits++; return new Response(bytes) }
    const online = await import('../../docs/studio/score.js?local')
    const score = await online.loadScorer()
    assert.equal(score.backend, 'Blood')
    assert.equal(await online.loadScorer(), score)
    assert.equal(hits, 1)
    globalThis.fetch = async () => new Response('', {status: 404})
    const offline = await import('../../docs/studio/score.js?missing')
    const fallback = await offline.loadScorer()
    assert.equal(fallback.backend, 'JavaScript')
    assert.equal(fallback({mode: 2, motion: 800}), score({mode: 2, motion: 800}))
  } finally {
    globalThis.fetch = previous
  }
})

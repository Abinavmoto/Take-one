// Input features are unitless integers from 0 to 1000. Keep arithmetic here
// integral so the JavaScript fallback and the generated Blood port agree.
export function rankEvidence(voice, motion, detail, exposure, change, mode) {
  const novelty = 1000 - Math.abs(2 * change - 1000)
  if (mode === 1) {
    return 60 * voice + 6 * motion + 12 * detail + 18 * exposure + 4 * novelty
  }
  if (mode === 2) {
    return 5 * voice + 52 * motion + 19 * detail + 16 * exposure + 8 * novelty
  }
  if (mode === 3) {
    const stable = detail < 1000 - motion ? detail : 1000 - motion
    return 3 * voice + 15 * stable + 55 * detail + 22 * exposure + 5 * novelty
  }
  return 22 * voice + 18 * motion + 30 * detail + 22 * exposure + 8 * novelty
}

function feature(x) {
  return Number.isFinite(x) ? Math.max(0, Math.min(1000, Math.round(x))) : 0
}

export function createScorer(port) {
  function score({voice, motion, detail, exposure, change, mode} = {}) {
    const args = [feature(voice), feature(motion), feature(detail), feature(exposure),
      feature(change), Number.isInteger(mode) && mode >= 1 && mode <= 3 ? mode : 0]
    const raw = port ? Number(port(...args.map(BigInt))) : rankEvidence(...args)
    return Math.round(raw / 100)
  }
  score.backend = port ? 'Blood' : 'JavaScript'
  return score
}

let loaded
export function loadScorer() {
  if (!loaded) loaded = (async () => {
    try {
      const response = await fetch(new URL('./blood-director.wasm', import.meta.url))
      if (!response.ok) throw Error('Missing shot ranking module')
      const {instance} = await WebAssembly.instantiate(await response.arrayBuffer())
      const port = instance.exports.rank_evidence
      if (typeof port !== 'function' || port(1000n, 1000n, 1000n, 1000n, 500n, 0n) !== 100000n)
        throw Error('Unexpected shot ranking module')
      return createScorer(port)
    } catch {
      return createScorer()
    }
  })()
  return loaded
}

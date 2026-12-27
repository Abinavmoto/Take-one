# Shot ranking in Blood

The [analyzer](../../docs/studio/analyze.js) samples candidate windows and passes measurements to [the scorer](../../docs/studio/score.js). A pure, deterministic function ranks these windows. It receives five measurements from 0 to 1,000 and one editing mode. The table gives the weight of each signal in percent.

| Mode | Voice | Motion | Detail | Exposure | Novelty | Stability |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| General (0) | 22 | 18 | 30 | 22 | 8 | 0 |
| Speech (1) | 60 | 6 | 12 | 18 | 4 | 0 |
| Action (2) | 5 | 52 | 19 | 16 | 8 | 0 |
| Detail (3) | 3 | 0 | 55 | 22 | 5 | 15 |

Motion measures activity within a window. Novelty peaks at a moderate change of 500 between windows. Stability is the smaller of scene detail and remaining stillness. The arithmetic stays integral until the last division by 100 and rounding in the browser. These weights are editorial choices. The score cannot identify machinery or infer what somebody said. Review suggested shots and captions.

## What Blood Anything contributed

We used [Blood Anything 0.2.0](https://github.com/vincentkoc/blood-anything/tree/995bc2434b66e46fcbb37a1480413ab3d8cadb34) as a development tool. A plan of the [earlier studio](https://github.com/Abinavmoto/Take-one/tree/40a13fcca01eca6d8d572c032754090e3dcbf55f/docs/studio) found 75 functions in 19 files. It marked 40 outside the conversion contract and 35 needing types. No files reported scan errors. The scan is an estimate of supported function boundaries.

We isolated the new rankEvidence function from browser APIs, supplied six i64 arguments and an i64 result, and constrained probes to 0–1,000. The first generated draft used a numeric helper for Math.min. An equivalent conditional made the port self-contained. The CLI generated [the Blood body](src/score.blood) automatically and recorded 27 bounded calls. We added the namespace and export annotation. The browser downloads the compiled Wasm module and falls back to the JavaScript reference if loading fails. Blood Anything is absent from the runtime.

The CLI native gate accepts compiler versions 0.0.19 through 0.0.22. It rejected our 0.0.23 compiler. We built the browser module directly with Blood 0.0.23 and wasm-ld 19. Independent tests compared the actual Wasm export with JavaScript across 12,500 boundary grid cases plus 10,000 reproducible random cases. All 22,500 agreed before and after rounding. The 4,575-byte build has no imports. This demonstrates equivalence on the tested inputs. It provides no evidence of a performance improvement.

## Reproduce from the repository root

Use Node 24 and Blood 0.0.23. For the optional first two commands, install the pinned Blood Anything CLI and its locked dependencies in a separate directory and put its executable on PATH.

```sh
blood-anything plan docs/studio --json
web/director/verify-port.sh
web/director/build.sh
node --test web/director/check.mjs
```

The scan of the current tree includes new functions. The verify script generates a draft in a temporary directory and compares it to the reviewed source without overwriting it. BLOOD_ANYTHING can specify another CLI path. BLOOD can specify another compiler path.

# Astra delta review A9 (server): the repairs after your groups A3, A4 and A8

Read `astra-common.md` beside this file first, with one change: try things at **`cd53900f`** for the two T-051 slices and at **`3471d419`** for the T-053 slice (`git switch --detach ...`, `npm run build:shared` in `projects/yaarian`). Database: `yaarian_astra_a9_test`. Scratch: `data/astra-a9/`. **No probes that kill connections or processes** (D-518); where you want one, describe it and I have it run. No docker.

You are a fresh reviewer. Earlier Astra reviewers failed three server slices; these repair them, and a fresh Opus reviewer passed all of them. This is round 2: judge the repairs against the old ids, and what the repairs themselves break.

| Slice | Diff | Old ids | New ids | Result file |
|---|---|---|---|---|
| T-051 J3a (CRITICAL `auth/**`) | 819bb174..7b1ad38e (merge b13ab4db of ea314bd8) | F-T-051-346 (MAJOR); MINOR 347, 348, 266 to 269, 281 to 283 | F-T-051-431 to 440 | `data/t051-j3a-astra-r2.json` |
| T-051 J3b (CRITICAL `calls/**`) | 7b1ad38e..cd53900f | F-T-051-331 (MAJOR), 326 (MAJOR); MINOR 311, 321, 327, 336, 371, 384, 391 | F-T-051-441 to 450 | `data/t051-j3b-astra-r2.json` |
| T-053 K2f (CRITICAL care: who may be suspended, and what a lift does) | 34376f07..032823a1 | F-T-053-401 (BLOCKER), 402 (MAJOR) | F-T-053-521 to 530 | `data/t053-k2f-astra-r2.json` |

**Read:** the briefs `T-051/j3a-brief.md`, `j3b-brief.md`, `T-053/k2f-brief.md`; the old results `data/reviews/t051-a1points-astra-r1.json`, `t051-h1h2-astra-r1.json`, `t051-h15b-astra-r1.json`, `t053-k2-astra-r1.json`; the reproductions `T-051/astra-a3/`, `T-051/astra-a8/`, `T-053/astra-a4/`; the Opus results `data/reviews/t051-j3a-opus-r1.json`, `t051-j3b-opus-r1.json`, `t053-k2f-opus-r2.json` with their probes `T-051/j3-opus-r1/`, `T-053/k3-opus-r1/`. Their open MINOR (F-T-051-401 to 403, 413 to 415, F-T-053-491) are being repaired now: do not report them again, but say if you hold one for more, with the reproduction. D-523, D-527, D-530, D-536 in `ship/decisions.md`.

**Questions**
1. **346:** is there any way left, in any use of the closing, that something half done is stored, or that something whole is thrown away without a word?
2. **331:** can the server call itself ready on something older than its own second, or call itself not ready for long although it is well? What would the watcher of a single machine do with it?
3. **326:** which other promise of the stop depends on an order that nobody wrote down?
4. **401:** a lift is refused while a call of the person is live. Find the person who can then never be lifted, and the call that survives all the same: a call that begins between two looks, a server that is off, a practice call whose switch is turned off, a call of a deleted account.
5. **402:** what is left between the last look at the clock and the commit, and does it matter?

Points of another task than the file's go into its summary with their status, not into its list.

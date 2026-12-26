# Astra delta review A6d (app): the repairs after your groups A6 and A7a

Read `astra-common.md` beside this file first. Scratch: `data/astra-a6d/`. App only: no database is needed, and no probes that kill connections or processes (D-518).

You are a fresh reviewer. An earlier Astra reviewer failed four app slices, each on one MAJOR. These four slices repair them; a fresh Opus reviewer passed all four. This is round 2: judge the fix commits against the old ids, and what the fixes themselves break.

| Slice | Diff | Old ids | New ids | Result file |
|---|---|---|---|---|
| T-048 A6a1 | f6128ce2..658720ff | F-T-053-351 (MAJOR) | F-T-048-486 to 490 | `data/t048-a6a1-astra-r2.json` |
| T-048 A6a2 | 658720ff..a1fc1a1c | F-T-048-441 (MAJOR), 442, F-T-053-352 | F-T-048-491 to 495 | `data/t048-a6a2-astra-r2.json` |
| T-048 A6b | a1fc1a1c..1afa7c41 | F-T-048-421, 422, 425, 447, 448, F-T-053-361 | F-T-048-496 to 505 | `data/t048-a6b-astra-r2.json` |
| T-051 A7 | 1afa7c41..39b4afe8 | F-T-051-236 (MAJOR), 237 to 239, 246 (MAJOR), 247, 256 | F-T-051-359 to 370 | `data/t051-a7-astra-r2.json` |

**Read:** `T-048/a6-fix-brief.md`, `T-051/a7a-fix-brief.md`; the old results `data/reviews/t053-s2a-astra-r1.json`, `t048-s5a4-astra-r1.json`, `t048-s5b-astra-r1.json`, `t051-h12b-astra-r1.json`, `t051-h11-astra-r1.json`; the old probes `T-048/astra-a6/`, `T-051/astra-a7a/`; the Opus results `data/reviews/t048-a6a1-opus-r1.json`, `t048-a6a2-`, `t048-a6b-`, `t051-a7-opus-r1.json` and its probes `T-048/a6-opus-r1/`. Its open MINOR (F-T-048-466, 471, 476 to 478, F-T-051-296, 297) are being repaired in the next slice: do not report them again, but say if you hold one of them for more than MINOR, with the reproduction.

**Questions**
1. The registration that is given up after 10 s (F-T-048-477): what is the worst that can come of it, for the person, for an invitation code and for the server's rule of one living account for each phone?
2. After a suspension, a sign-out or a deletion: which late answer, timer or listener did neither review think of?
3. The check after three failures: is there an order of events in which a suspended person never learns it, or an active one is shown the suspended screen?

Points of another task than the file's go into its summary with their status, not into its list.

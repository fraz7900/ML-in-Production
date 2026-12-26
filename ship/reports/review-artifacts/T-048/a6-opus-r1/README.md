# Opus round 1 on T-048 A6a1, A6a2, A6b and T-051 A7, at 39b4afe8

Run from `projects/yaarian/apps/mobile` after `npm run build:shared`:

    PROBE_CACHE=x ../../node_modules/.bin/jest --config ../../../../data/t048-a6-opus-r1/probe.config.js --runInBand --forceExit --testPathPatterns "opus-r1/own/ending"

- `a6/`, `a7a/`: the second reviewer's probes, unchanged. 29 of 36 pass. The 7 red ones: 423 (twice) and 424, not in these slices; 421, 237 and 247, which assert the old behaviour; 448, whose wait does not use the controller's timer.
- `own/ending.test.ts` (351): 8 pass, 1 red on purpose (F-T-048-466, the drain).
- `own/renewals.test.ts` (441, 352, 442): 3000 random orders, 3632 checks after three failures. 1 red on purpose (F-T-048-471).
- `own/lostStatus.test.ts`: F-T-048-471 in the real app. 1 red on purpose.
- `own/storage.test.ts` (421, 422): 13 forms of the sign-in with 11 of the mark. 1 red on purpose (F-T-048-476, second half); its first half is in the printed table ("cut off | other's").
- `own/register.test.ts` (448): 2 red on purpose (F-T-048-477).
- `own/words.test.ts` (246): every pair of word and status in the server's source.
- `own/speech.test.ts` (236): 1 red on purpose (F-T-052-273, known).
- `faults/`: 40 faults put in while jest reads the file. `node ../../../../data/t048-a6-opus-r1/faults/run.js 0 1`. `logs/loaded.txt` has one line for each fault that was loaded. 38 are seen. `callsClient` changes no behaviour; `statusLeaks` is not seen (it costs one more status question).

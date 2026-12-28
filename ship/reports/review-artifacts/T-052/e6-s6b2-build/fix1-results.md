# T-052 S6b1b fix pass 1 (F-T-052-1820), 2026-12-28

Branch `agent/T-052-s6b1b-words`, pushed, head `9269e00e131e6ed92ce21462e99d5577200d266e` (from `d86c7b89`).
32 added, 3 deleted lines: `call-step.ts` 9/3, `loop-all.test.ts` 23/0.

- `ce89b237` red test: live (`accepted`) call, four moments, for each of the three kinds of room work.
- `9269e00e` repair: the four states of a finished call stand once (`over`), used by `ready` and by the late question.
  Late = not over, or no room work holds it. `erase_waits_for_room` unchanged. Comment of `callNotHeldSql` rewritten.
  Test for `ended`, `expired`, `cancelled` (no `erase_late` with young room work) and `ringing` (`erase_late`).

README at this head says nothing about calls a room holds, so it is unchanged. S6b2b's "not calls that only room work
holds" stays true. The comment in `all-queues.ts` ("What only a room holds is not late") stays true.

## Red run (before the repair)
3 failed, 27 passed (30): `AssertionError: young row: expected [] to deeply equal [ 'erase_late' ]` (all three kinds).
The run before that was red for the wrong reason (`call_refs_pkey` duplicate: my test reused the room test's ids); the
test got ids of its own before it was committed.

## Green (tree of `9269e00e`)
52 files, 962 of 962: `src/safety/erase`, `src/lock-sites`, `settings-list`, `backend.test`, `calls-off`,
`auth/account-status`, `talk/readme`, `pr139-opus-probe`. Typecheck and lint green.

## Tests for the brief's point 3 that stood already (not written twice)
`says erase_waits_for_room, not erase_late, once %s has held a call an hour` holds a `declined` call for each kind of
room work: at 59 minutes no word, at 61 minutes the room word only.

## Planted faults (transform in `services/backend/data/t052-s6b/fix1/faults.config.mjs`; `loop-all.test.ts`, 34 tests)
Each run logged `FAULT LOADED`.

| Fault | Red | Message (AssertionError) |
|---|---|---|
| state left out of the late question | 4: live ×3, `ringing` | `young row: expected [] to deeply equal [ 'erase_late' ]` |
| `AND` in place of `OR` | 5: "a call from its time on", live ×3, `ringing` | `late: expected [] to deeply equal [ 'erase_late' ]` |
| `ended` missing | 1: `ended says []` | `expected [ 'erase_late' ] to deeply equal []` |
| `expired` missing | 1: `expired says []` | same |
| `cancelled` missing | 1: `cancelled says []` | same |
| `declined` missing | 21, among them the room test ×3 | `59 minutes: expected [ 'erase_late' ] to deeply equal []` (part of the output was cut) |
| room cleanup left out | 4: room test, `ended`, `expired`, `cancelled` | `59 minutes: expected [ 'erase_late' ] to deeply equal []` |
| room provisioning left out | 1: room test | same |
| webhook inbox left out | 1: room test | same |
| room word only for finished calls | 3: live ×3 | `old row: expected [ 'erase_late' ] to deeply equal [ Array(2) ]` |

"Kind left out" was planted in the late question's exception only.

## Higher up (not joined)
- S6b2a1 (`b7d0d66e`): `call-step.ts:29` `callFreeSql` must become "not over, or no room work holds it".
  `callNotHeldSql` (lines 32-33) and `report.ts:61` (late calls of `erase check`) both use it. Test in `report.test.ts`:
  an `accepted` call of a pair ended over 60 hours ago, with young room work, gives `late=1` and `result=late` with
  `ERASING=all`. The finished, held call there ("never as late", `declined`) keeps `late=0`.
- S6b2b: in `loop-all.test.ts`, "the room word for a call that is still live" must expect
  `["erase_late", "erase_waits_for_room"]` (approved by the orchestrator, for the join). From reading `report.test.ts`
  and a search for live states in the erase tests, I found no other case with the old answer.

## Not done
No full run, `npm run test:m1` or `scripts/check.sh`. The reviewer's `live.mjs` was not run (its case is now the test).
F-T-052-1821 not repaired here (S6b2b has it). No log files, as told. dcg 721751 (my redirect into a folder that did
not exist yet) was reported and not worked around.

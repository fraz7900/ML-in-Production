# T-041 S5e (app): the name survives a rebuilt call screen, and a block with no sure answer is called unknown

Branch `agent/T-041-s5e-name-and-block`: from `4326f222`, with `74ecdbca` (T-033 S3f) merged. No change in `packages/shared` or in the server.

## Merge
One conflict, `apps/mobile/src/viewmodel/callUi.ts`: both sides stay. `activeStatus` (the trunk) comes first, then `overlayShown` (S3f). Neither body changed.

## 1. The name (F-T-041-1041, 1043)
`CallRuntime.peerName` keeps the handle, not the component. Memory only. It is dropped when the call screen closes, also while no screen is drawn, and on `close`. Test `t041-s5e-name`. The B2 test has a name that says what it does.

## 2. A failed block (D-363, D-449)
"Couldn't block this person" is no longer in the code (T-033 S3e replaced it). What was still wrong: a profile or chat said "Something went wrong" or "Can't reach Yaarian" where the block may be stored, and a later proof removed the line without a word.

| Way | Server | Profile and chat now | Call now |
|---|---|---|---|
| 204 | stored | "Blocked." | ended call, no note (as before) |
| 503: room of the ended call not yet closed | stored | "We don't know…" | "We don't know…" |
| other 5xx, bad reply | unknown | "We don't know…" | "We don't know…" |
| no answer, or none in 30 s | unknown | "We don't know…" | "We don't know…" |
| 400, 401, 404, 429 | this request refused | the words for that refusal (as before) | "We don't know…" (as before: the controller only says ok or failed) |
| `block.applied` before the failed answer | stored | "Blocked." | no doubt shown |
| `block.applied` or a late 204 after it | stored | the line becomes "Blocked." (new) | doubt and Block go away (as before) |
| repeat: Block or "Try again" | stored before: 204 at once, no 503 | "Blocked." | box entry goes away |

No new sentence. In the box, a confirmed block makes the entry go away and nothing is written in its place (as before).

Four existing tests files expected "Can't reach Yaarian" for a block with no answer. Those expectations now say "We don't know…". Report expectations are unchanged.

## Not done, for a decision
- The ended call never says "Blocked.", after a success or after a later proof: existing tests require no note there.
- The server could answer 204 once the block is stored (`services/backend/src/safety/routes.ts`, the `throw new HttpError(503, …)` after the transaction). Without that, a first 503 shows "We don't know…" until `block.applied` or a repeat. The app repair does not need it.

## Checks
Mobile suite 164 suites, 2219 passed, 10 todo. Typecheck, lint and `bash scripts/check.sh` pass. Eight planted faults each turn a test red. Without the merge: 309 lines added, 28 removed (250 of the added in the new tests), above the 220 the brief set.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

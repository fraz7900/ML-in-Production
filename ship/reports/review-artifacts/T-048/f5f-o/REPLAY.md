# Replay, Opus O, F5c to F5f

Subject `998c7bee..637021c2`. Run from the worktree root at `637021c2`, after `npm --prefix projects/yaarian run build:shared`.
Cache off in every run. No tracked file is changed: `faulty.js` puts a fault or an older version in while loading and writes `put` and `ran` to `marks.txt`.

## The open MAJOR, F-T-048-795

```
node data/f5f-o/run.mjs e-head "data/f5f-o/e\.test"                  # 4 of 12 fail: said twice
FAULT=base998 node data/f5f-o/run.mjs e-998 "data/f5f-o/e\.test"     # 998c7bee: the same 4 fail
FAULT=basebc7 node data/f5f-o/run.mjs e-bc7 "data/f5f-o/e\.test"     # bc70285a: the same 4 fail
FAULT=base5a7 node data/f5f-o/run.mjs e-5a7 "data/f5f-o/e\.test"     # 5a737376, before F5: 12 pass
```

An older version means its `SignedInApp.tsx`, `ReportPanel.tsx` and `safetyOutbox.ts` in the app as it is at the head.

## Everything else

| What | Command after `node data/f5f-o/` | Result |
|---|---|---|
| 790 | `run.mjs wait "saved/wait\.test"`, `run.mjs check "saved/check\.test"` | 8 and 22 pass |
| 780, 760 | `run.mjs receipt "saved/receipt\.test"`, `run.mjs f5d "saved/orders\.test"` | 8 pass; 12 pass, 2 fail (known 761) |
| 750, 751, 753 | `run.mjs f5c-a "saved/(q1\|q5\|dual)\.test"`, `run.mjs f5c-b "saved/(q4\|live\|profile)\.test"` | 19 and 16 pass |
| Covers, storage notice | `run.mjs a "data/f5f-o/a\.test"` | 26 pass |
| Calls | `run.mjs b "data/f5f-o/b\.test"` | 16 pass |
| Receipt and move together | `run.mjs d "data/f5f-o/d\.test"` | 8 pass (D1 could not leave the chat beneath the cover) |
| Random orders, `SEEDS=60 PART=0` to `8` without 4 | `run.mjs c "data/f5f-o/c\.test"` | 480 pass; `KNOWN795=0 PART=6` fails at seed 6029 |
| Late-thanks suites, `APPSIDE=1` | `run.mjs near "__tests__/(f5[bcdef]?App\|t033-s3e-(answer-limit\|opus-r1\|safety-notice))\.test"` | 217 pass |
| Call, practice, landing, block suites | see `log-near55.txt` | 170 pass |
| Faults | `sweep.mjs <name> own "<pattern>" <part> <parts> [keys]` | `sweep-*.txt` |

## Faults

43 planted one at a time, each with its mark. 35 are killed by the app's own tests, among them the kept `snapshotSkip` and `m11_onlyUnseen`. 8 survive:

- `spokenOnlyFree`: a real gap in the tests, F-T-048-796.
- `keyChat`: no difference to the person. The way from or to a chat always changes `chatWith`, which clears a thanks that was said. A profile that is loaded is never lost, so the waiting and setup screens never change places with a chat.
- `formNoClear`, `alreadySaidFalse`: two guards of one thing. Both away (`formBoth`) is killed.
- `shownForAnyBox`, `keyWithoutBox`: one app screen never sees two outboxes; the sign-in screen lies between. By reading.
- `markSilent`, `markAnyId`: no difference in my probes and 60 random orders.

`sweep-probe1-0.txt` and `sweep-probe2-0.txt` are older than the last change of the model in `c.test.ts`: the kills "seed 6029" there come from 795, not from the fault. `sweep-eq1-0.txt` and `sweep-eq2-0.txt` replace them for `formNoClear`, `markAnyId` and `markSilent`.

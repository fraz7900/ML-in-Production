# T-047 S5 and S5b, Opus review round 1: unfinished notes (2026-12-23)

**No verdict. This review was cut off and counts as not run.** Head `cbd719b5`, object `b4519a2f..cbd719b5`.

No test was started, with or without a fault. Everything below comes from reading the code, except the line counts.
No finding ID has been given out, and there is no result file `data/t047-s5-opus-r1.json`.

## Suspicions, not reproduced
1. **A wrong server can be reported as "this computer was too slow to try it".** Still red, but the message blames the
   computer. When no wait was seen, "late" is computed from when the lock was let go, and that is after the reply.
   - Offer expiry (`consent-v3-routes.test.ts`): every v3 reply is held to t+2 s, and late is 1 s or more. If the server
     never waits for the owner row (for example it answers 409 or 500), every round is late. The check "no lock wait seen
     on the owner row" then looks unreachable.
   - ONE budget (`consent-era.test.ts`): a barrier that skips the era row waits for the table until 3 s; the fence is let
     go at about 3 s, and late is over 2.5 s.
   - Uncertain listing (`join-removal.test.ts`): a server that never answers, or is stuck before the lock, gives
     `usedMs` of about 10 s or 3 s, and late is over 2.5 s. With no answer, three rounds of 20 s or more also pass the
     60 s test limit.
   - `holdTwoWaits` does not have this: it calls an unseen first wait late only when there was a gap between looks.
2. **Offer expiry: the room to notice its old fault is now perhaps a few ms (was about 550 ms).** `letGo` is taken after
   the reply to COMMIT, and an expiry sealed after the wait is compared with it. If Postgres sends that reply late while
   the waiting request goes on, the fault could pass. That would contradict the text ("It cannot turn a fault green").
   Possible repair: compare with the time just BEFORE COMMIT is sent; keep `letGo` for the lateness sum.
3. **Offer expiry on correct code:** a standstill of the test process of about 1.9 s after the release would use up the
   2 s request budget: 503, and the round is not late. This test does not use `watchStandstill`. The old test had a
   similar limit, so probably not a regression. The text names only Postgres or the child standing still.
4. **`app.test.ts`, `killed`:** `index.ts` handles SIGTERM once it serves. A child that wrongly serves and is then killed
   may exit without a signal, so `killed` could stay undefined. The next checks should still be red.

## Read, no problem seen so far
- `judgedRounds`: `never` runs before lateness is looked at, and three late rounds are red.
- Merge `8b9f5fc3`: the combined diff shows two conflicts, solved as the text says; nothing seen to be lost.
- `createAppPool`: the default is unchanged; only `test-db.ts` and `app.test.ts` pass the fourth argument.
- `budget.test.ts` new test, `recording-pool.ts` above 0 (262, 222): the logic looks right.
- Token 404: looks every 40 ms while the requests run. I found no background work that would wait for the held row, but
  this check was short.
- Measured with git: S5 without the merge 332 added, 121 removed (272 and 61 without indentation); S5b 44 and 13. As the
  text says.

## Not done
All fault and delay runs; standstill of the child or Postgres; status of 183, 186, 201, 202, 221 to 225, 261 to 263;
the author's fault table, test counts and load rounds; suites that may depend on the pool's old 2.5 s connect limit.

## Scratch, left in place
- `m/`: copy of `services/backend` and `packages/shared`; `m/node_modules` is a link to `projects/yaarian/node_modules`.
  **Unchanged code: `patch.py` was never run.**
- `patch.py`: puts faults (`F=`) and delays (`D=name:ms`) into `m/`. Untested; it reads the originals from
  `projects/yaarian`, so the folder must be on `cbd719b5`.
- `run.sh FILE NAME ENV=...`: one file, one worker, `--fsModuleCache=false`. Untested.
- Planned: `F=put500` and `F=sealLate` with `D=ack:50` (offer expiry), `F=eraNoRow` (ONE budget), `F=noAnswer` and
  `F=joinStuck` (listing), `D=after:1900` (offer expiry, correct code).

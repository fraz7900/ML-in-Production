## Summary (T-048 A7i)

Fixes the six MINOR points from T-048 A7g/A7g2 Opus round 1 (`F-T-048-492`, `536`, `537`, `538`, `539`, `540`):

1. **F-T-048-492:** `AuthController.connectionAccepted()` now advances `countsFrom = this.asked + 1` so an answer asked before a connection was accepted opens or bars nothing; `connectionOpened()` only ends the watch (comment updated).
2. **F-T-048-536 & F-T-048-539 (plus addition 6):** `AuthController.connectionRefused(token, accepted = false)` handles both cases. Whenever a connection that had been accepted is lost (however short it stood), the status is asked after 0–10 s, floored at 60 s after `lastAsked` (recorded on every `checkAccount()` call, reset on a new sign-in, checked against both clocks so either reaching 60 s clears the floor). If a watch is already waiting longer, it is pulled forward while keeping one watch. Refused connections keep the third-failure + 5–7 min rule. A watch question that gets no answer (lost, 503, time-out) is retried once after 60 s before the 5–7 min wait holds. Nothing is asked when barred, key-dead with unknown deletion, or signed out; never two watch questions at once. `SignedInApp` only reports `onRefused(true)` (accepted then closed) or `onRefused(false)` (third refusal without acceptance).
3. **F-T-048-538:** `eventSocket.ts` adds the 0–5 s chance scatter up to the third wait (`backoff <= 4 * INITIAL_BACKOFF_MS`) so a second restart within 10 s does not cause a rush.
4. **F-T-048-537:** `eventSocket.ts` accepts an optional `onForeground` subscribe hook (wired to `watchForeground(AppState, ...)` in `SignedInApp.tsx`). Returning resets `backoff` to `INITIAL_BACKOFF_MS` and pulls a longer pending timer forward without opening a second socket when open/connecting, doing nothing after stop, and rate-limiting repeated returns by the first wait with its random part.
5. **F-T-048-540:** Updated `docs/client-sync.md` and the `checkAccount` doc comment to match the new rule with numbers.

## Measured numbers

Simulation (`data/t048-a7i-measure.mjs`, mirroring the exact constants and equations; 20 seeds per hourly case, 1000 phones per restart gap; note: standalone model, not the full React harness):

- **Longest time until a suspended person knows (awake, idle):** ~70 s (60 s floor after last question + 0–10 s spread when no question was sent in the last 60 s; previously up to 417.5 s).
- **Questions per phone per hour:**
  - Refused: `10–11` (mean `10.6`), `158–169` connections/h
  - Accepted and closed at once: `60`, `161–171` connections/h
  - Cut every 8 s: `60`, `118–125` connections/h
  - Cut every 11 s: `59–60` (mean `59.1`, down from 251), `251–257` connections/h
- **1000 phones, peak connections/s (restart 1 → restart 2):**
  - 4 s gap: `215/s → 223/s` (previously `1000/s` in one second)
  - 8 s gap: `215/s → 214/s`
  - 9.9 s gap: `206/s → 204/s`
  - 12 s gap: `228/s → 219/s`

## Faults checked (each confirmed red, then restored)

| Fault | Test that went red |
|---|---|
| 60 s floor forgotten at `connectionOpened` (`this.lastAsked = null`) | `a7iFixes.test.ts`: `remembers the 60 s floor across checkAccount and connectionOpened` |
| Watch question asked beside an in-flight question (`questionsOut > 0` disabled) | `a7iFixes.test.ts`: `never asks two questions at once and skips when barred or signed out` |
| `onForeground` disabled in `eventSocket.ts` | `a7iFixes.test.ts`: `F-T-048-537: foreground resets backoff, rate-limits returns, ignores open/connecting/stopped` |
| `this.countsFrom = this.asked + 1` missing from `connectionAccepted` (492) | `a7iFixes.test.ts`: `bars nothing if asked before connectionAccepted, even before 10 s` |
| Chance scatter only at `backoff === INITIAL_BACKOFF_MS` (538) | `a7iFixes.test.ts`: `F-T-048-538: adds scatter at 1000, 2000, 4000 ms, and none at 8000 ms` |
| No-answer 60 s retry disabled in `askWhileRefused` (addition 6) | `a7iFixes.test.ts`: `retries a watch question with no answer once after 60 s, then waits 5..7 min` |

## Tests & faults

- Tests first (red: 6 failed, 3 passed; addition 6 red: 1 failed, 9 passed), then green in `__tests__/a7iFixes.test.ts`.
- Updated existing assertions that encoded the old rules (`a7dFixes.test.ts`, `a7gFixes.test.ts`, `a7fFixes.test.ts`, `renewAfterRefusals.test.ts`) and `test-support/realApp/world.ts` (`GET /v1/account/status` stub + app-level watch cleanup on test unmount).
- Verified with `npm run typecheck`, `npm run lint`, `npm test -w @yaarian/mobile -- --maxWorkers=4`, and `bash scripts/check.sh`.
- Plain merge of `be1b36c7` (`origin/agent/T-052-a7h2-walk`) at `60b801db` (zero conflicts); full mobile run green (244/244 suites, 3730 passed, 10 todo).

Not verified: real device, real sleep timers, live server/database/proxy load.

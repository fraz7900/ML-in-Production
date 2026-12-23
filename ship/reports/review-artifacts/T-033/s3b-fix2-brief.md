# T-033 S3b, pass 2 (D-338, D-339)

You know this slice; no read-back. Branch `agent/T-033-s3b-renew-margin`, start from `90e52064`, new commits only.
The fresh Opus passed 90e52064 (381 to 385, MINOR). The Astra review was cut off by its provider without a verdict, but its test showed a real fault (D-338, counted as MAJOR).
In the main checkout: `data/reviews/t033-s3b-opus-r2.json`; tests in `ship/reports/review-artifacts/T-033/s3b-opus-r2-tests/` and `s3b-astra-stopped/` (`t033-s3b-astra-r1.test.ts`, cases 401, 402, 403, 410; run on 90e52064: three cases of 401 fail, at 825d2610 they pass).

## 1. The old copy of the app (D-338), first
If `AppRoot` is unmounted and mounted again in the same running app (Android: "back", then open again), the old `AuthController` keeps its waiting check and its own `SessionStore`. After a sign-out in the new copy the old one renews and writes the old sign-in back, even over a new account.
- The controller can be stopped: no waiting check, no trigger, and a late answer changes nothing, neither in memory nor in storage. `App.tsx` stops it in the clean-up of its effect. A new `load()` makes it usable again (React may run effects twice in development).
- One `SessionStore` for the whole running app instead of one per mount, so that its idea of the live session is shared and `updateExpiry` of an old copy writes nothing. Tests must still be able to pass their own store.
- The same for a renewal that is under way at the moment of the unmount (older, from #200).
- Check the other things `AppRoot` creates (scope owner, API client, event socket): does an old copy keep any of them alive? If yes, tell me; repair it here only if it is the same clean-up.

## 2. The rules (D-339)
- **383:** renew when fewer than **29** days are left (was 20), so about once a day of use.
- **382:** only a **success** holds for an hour. Every other answer (4xx, 429, 5xx, unreadable) and no answer hold for the short wait, with the own check afterwards.
- **381:** the short wait is **15 seconds** (was 60); the own check one second later.
- **384, only for the renewal:** a 401 ends the session only when the body is our server's own error (`unauthorized`). Any other 401, or one whose body does not end within the 10 seconds, counts as no useful answer. This takes back F-T-033-301 on purpose: a dead session that lives a little longer does no harm, a wrongly erased one is lost. All other requests stay as they are (own slice later).
- **385:** take over the two ready tests.
- Case 410 (a few seconds left): only if it follows from the rules above; otherwise name it as a limit. 403 likewise.

## Tests and checks
Red first. The three 401 cases, the 13 `-loss` tests and the two of 385 are green afterwards, or you say for each why it cannot be. Existing tests that relied on a 429 for the hour now use a success; the assertions stay. Two attempts never at once; at most 4 a minute in an outage; with 25 days left one renewal a day at most.
Typecheck, lint, mobile tests, `bash scripts/check.sh`; at most 2 workers. Push once; no pull request. Bring `data/pr-t033-s3b-body.md` up to date (rules, limits, review rounds).
Commands as in D-331. A blocked git command: report the code and wait. No `git fetch`, no install. Finish with a short message: head, results, open points.

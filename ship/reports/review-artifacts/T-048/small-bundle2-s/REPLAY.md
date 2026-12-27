# Small bundle round 2, Astra S

PASS at ec571f861a57183da3717f9d746d1fd22f1e5ece versus main 5a1fabf75b5d845ea9a1a1b6960d7d2ac83edb24. Reviewed only the three files changed since 26d5bd38b36b27bdf8a36335ef9c425fed4c85c5. See t048.json for dispositions. No tracked edits.

From the worktree root, keep these files in data/smallb2-s and use existing Node 24 dependencies. The two drivers run one worker each, disable caches and continue past expected reds. Inspect individual logs for assertions. No full mobile suite, full upgrade file, typecheck, lint, repo checks, CI or device run.

## Mobile

Run `node data/smallb2-s/app.cjs` or append mode names. Adapted round 1 S app.cjs, wrap.cjs, extra.ts and jest.config.cjs for the review head, new modes and scratch. Moved the mixed retry flag check in extra.ts to after await retry as approved. The branch test still checks retained entries synchronously. Added first-during-drain checks for success, failure and timeout. Loaded O's unchanged closed.test.ts in memory via the f8bReportWords test path with import paths remapped. Main comparisons substitute only main's outbox, the only changed runtime file. Each Jest log identifies the loaded mode. Planted changes print fault_ran.

| Modes | Head | Main |
|---|---|---|
| head / base, committed close tests | 9 passed | 3 passed, 6 failed |
| probe-head / probe-base, S plus three new | 27 passed | 21 passed, 6 failed |
| opus / opus-base | 26 passed | 14 passed, 12 failed |
| open / open-base, nine nearby suites | 224 passed | 224 passed |
| edge / edge-base, additional edge.ts | 2 passed, 1 failed | 2 passed, 1 failed |

Both lock holders release through finally (ReportPanel.tsx 411 and safetyOutbox.ts 471). Pending retries with both outcomes released on both versions. For 880 run `node data/smallb2-s/app.cjs edge edge-base`. The subscriber waits past toBox until the message ID is published inside a direct start. Output on both was `direct attempt true 1 []`. No words or keys remained. Only the zero expectation failed. The app's subscribers read state or clear thanks, with no ordinary close at that point.

All seven mutations failed as expected. reset duplicated two requests across the two cases, stuckLock failed five release checks, nonzero failed the toBox return check, noAttempt sent after close, guardClosed suppressed a first press, twice and loseOlder failed the mixed open-box case.

## Backend

Run `node data/smallb2-s/server.cjs` with local Postgres, Redis and yaarian_smallb2s_test free. The driver created and dropped that database. Adapted S server.cjs and gap.mjs for this head, scratch, database, armedAt and focused matrix. Vitest --no-fsModuleCache. TEST prints the original test hash, LOADED identifies the app transform and PROBE identifies executed calls, stalls and timer events. The socket wrapper is local to the first upgrade on a fresh app in each row. It forwards receiver, arguments and return value. The server got its socket back and the callback fired. A zero call followed by a stall before the positive one measured 3016 ms.

No-answer elapsed ms rounded, healthy passed and 2200 failed at the 2500 threshold in every pair. Early suffix selects the fault. Pauses lasted 600 ms.

| Mode | Healthy | 2200 |
|---|---:|---:|
| plain | 3033 | 2221 |
| afterArm | 3021 | 2228 |
| beforeArm | 3018 | 2214 |
| gap between connection and request | 3016 | 2208 |
| before acceptance | 3025 | 2218 |
| at0 | 3025 | 2222 |
| at200 | 3021 | 2221 |
| at450 | 3020 | 2220 |
| late request after pause | 3016 | 2214 |
| opus later upgrade listener | 3022 | 2216 |

No material timing disturbance in the no-answer pairs. Missing request and omitted timer both reported “Server did not set the upgrade timeout”. The omitted timer case finished in 9717 ms. Both rows also ran healthy and with 370 ms. The unread 32 MiB row measured 6056 ms healthy and 780 ms short, consistent with buffered writes resetting idle time. Both 370 ms cases failed as expected. The remaining scenarios targeted only the no-answer row.

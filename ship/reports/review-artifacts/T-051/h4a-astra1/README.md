# Astra review of H4a at db6c1071d

All paths below are relative to the review worktree. Node 24. Run each command separately. All test and build commands use the shared lock. Do not run image builds concurrently with a previous case. Each image is a single COPY over the local stock image. Only the selected case writes a marker. Replacing this review tag after each completed run removes the prior fault from the next case. No change to the stock image, compose files or tracked code.

## Reproduction

From the worktree root, use one case at a time. Substitute parsed, late, json, url or error for peer. From projects/yaarian run the second command after the first succeeds. The observer records only the case name, count and proof result. It follows stderr through final termination. Count only matching case names. The proof should return 1 and name the leaked kind for each case.

    flock -w 7000 /tmp/yaarian-tests-a.lock docker build --network=none --pull=false -t yaarian-backend:h4a-rev-a --build-arg CASE=peer data/h4a-review/image
    flock -w 7000 /tmp/yaarian-tests-a.lock node ../../data/h4a-review/verify.mjs

For coverage and interruption tests from projects/yaarian run

    flock -w 7000 /tmp/yaarian-tests-a.lock node --import tsx --import ../../data/h4a-review/probe.mjs scripts/try-server-logs.ts yaarian-backend:t051-h9a situations

The situations test combines three independent gaps in the real CLI with no planted log leaks. In 3d7a4b8e it reported query 0 after transport failure, observed CLOSED before stopping both services, and observed a completed HTTP response before backend stop by delaying the third lock observation. All passed with exit 0. Fixing any one should turn its own check red. Replace situations with start, held, oneoff or cleanup to send one signal to the proof process.

From the worktree root run

    flock -w 7000 /tmp/yaarian-tests-a.lock node data/h4a-review/session-url.mjs
    flock -w 7000 /tmp/yaarian-tests-a.lock node data/h4a-review/forms.mjs
    flock -w 7000 /tmp/yaarian-tests-a.lock node data/h4a-review/output.mjs
    flock -w 7000 /tmp/yaarian-tests-a.lock node data/h4a-review/output.mjs throw

## Stock and scope

Stock yaarian-backend:t051-h9a project 7819f561 passed. The independent try-out 2bc23add passed. npm run build:shared, npm run typecheck, npm run lint, and npx --no-install tsx scripts/server-logs-search.test.ts (5 tests) passed under the lock. move.py compares old and new lines. The try-out checks themselves match, including an unchanged block of 211 lines. Alongside ordered staff answers, prepare now takes overrides, usage checking is a function and run wraps the original cleanup. The extra await after prepare may introduce a stop point. No change to the try-out checks observed.

The staff terminal intentionally shows the code via exec. This is not PID 1 log output. The proof marks both shown and normalized forms and uses the normalized value in the signup header. It does not print the terminal capture. Handles, bios, messages and report text reach successful public writes. A message reaches a waiting INSERT before the hold check sees it. The install ID, session key and code travel to the backend, which hashes sensitive inputs before database lookup. Redis rate counters see digests, not raw texts. The request during each outage carries the message, authorization and common headers. A failed upgrade cannot send the frame payload. The malformed frame is separately sent after a 101 upgrade. No raw mark depends exclusively on that failed upgrade for coverage of its kind. The probes do not show signup, profile and report writes under outage. The brief lists these in the healthy path. No push token exists. The settings marks cover both database passwords, cursor secret, LiveKit key and secret. The admin password is for Postgres initialization. LiveKit calls are out of scope.

The opaque account ID is used in paths and bodies but not searched. It is a permitted pseudonymous identifier in contracts and is absent from the acceptance list. Client-Version is a fixed app release in both header and signup body, distinct from a device identifier. It is not marked. Both are worth adding for stronger coverage. The peer IP is explicitly forbidden in backend logs. No conclusion about H4b or an outside address follows from a loopback run.

docker ps -a with the project label includes stopped and one-off containers. Both pipes feed exec. Shared string concatenation of arbitrary stdout and stderr chunks can splice a long line. The start counts and same IDs support the ordinary snapshots, but a byte count of decoded payload omits JSON driver overhead and cannot establish nonrotation by itself, especially for the one-off lacking a first-line count. No real rotation reproduced. The README overstates complete coverage and implies killing Redis though only stop/start is used.

## Image results

The four separately selected cases below all matched the independent follower's case name. Line counts are from the backend stderr follower, excluding the last part of any previous backend instance. No proof leak check turned red for any case.

| Case | Project suffix | Lines | Exit | Result |
|---|---|---:|---:|---|
| peer | cf6331ec | 84 | 0 | Missed the real socket address |
| parsed | 18642f77 | 44 | 1 | No address warning. Postgres failed to become healthy after kill, subsequent checks failed too. Inconclusive for overall exit |
| late | 8d38a0c7 | 1 | 0 | Missed the final SIGTERM User-Agent |
| json | 3e8685e2 | 84 | 0 | Missed JSON strings with the first letter escaped |

The orchestrator shortened the run list after the JSON case queued. No further plants, retry, PostgreSQL configuration variants or suite run. The url, error and buffer cases in the preload are unused. No tracked edits, no settings left, no review containers or networks left, temporary image removed.

Interruption observations were SIGINT during up (821ec445), SIGTERM at a real lock wait (c5f05dd0), SIGINT 350 ms after the one-off compose command started (97f5802c), SIGTERM during down (5395d51d). All exited 1 with a stop notice and without the final success verdict. The one-off timing is relative to the command spawn. Its exact container state was not sampled at signal delivery.

The output test simulates exec echoing its failed argv. In both returned and thrown error paths, printedMark was true. It captures the output internally without printing the value. A missing pg module by itself did not reproduce that error. The session URL test fails because the URL contains the same key as the Authorization header. The form matrix passes 7 of 14 cases, including plain, upper, canonical URL, standard JSON and three base64 offsets.


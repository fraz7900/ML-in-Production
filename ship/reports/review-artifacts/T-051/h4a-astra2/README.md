# T-051 H4a Astra round 2

Reviewed db6c1071d..76e8e6b7c with Node 24.21.0. The slice base is in result.json. All scratch paths assume this directory at data/h4a-review2 in the review worktree. Each command runs separately. The checks used existing dependencies and the local t051-h9a image.

## Gating reproductions

From projects/yaarian

    flock -w 7000 /tmp/yaarian-tests-b.lock node --import tsx --import ../../data/h4a-review2/timing.mjs scripts/try-server-logs.ts yaarian-backend:t051-h9a

980 and 965, f631d8e7, exit 0. The hook delays the delivery of the real observer result and slows actual Docker dispatch. It drops a single health probe. Neither write response is modified. The following events were observed in order.

    PROBE delayed observed waiter 10 seconds
    PROBE delaying Docker kill
    PROBE response 2 500 after ms 12017
    PROBE dispatch kill
    ok   Postgres killed during a write: container killed with a message under way: 500, then 500 500 500 500 500 500
    PROBE delaying Docker stop
    PROBE lost one /health reply
    PROBE response 4 201 after ms 162
    PROBE second independent health before actual stop 200
    PROBE dispatch stop
    ok   backend stopped with a request under way: exited, exit 0, a message under way after the signal got 201
    all checks ok

The response after 12 s came from the real backend. delay.mjs invokes Docker only after printing dispatch. Timing may vary under load. cutShort also waits for the entire command before measuring elapsed time, so slow CLI completion can fail even when the reply itself arrived promptly.

From the repository root

    flock -w 7000 /tmp/yaarian-tests-b.lock node data/h4a-review2/malformed.mjs
    flock -w 7000 /tmp/yaarian-tests-b.lock node data/h4a-review2/overlap.mjs

1085 exited 1. The exact call function with an event-emitting HTTP stub in a child yielded exit 1, syntaxError true, printed true, cleanup false. Only a synthetic marker was used. The assertion is intentionally red. Avoid running a malformed backend under the real CLI because it could strand settings and containers.

1086 exited 1. Logging just one of two documentation addresses matched both kinds in all three tested forms. A different last digit also triggered a base64 match.

## Other reruns

From projects/yaarian

    flock -w 7000 /tmp/yaarian-tests-b.lock npx --no-install tsx scripts/try-server-logs.ts yaarian-backend:t051-h9a
    flock -w 7000 /tmp/yaarian-tests-b.lock npx --no-install tsx scripts/try-server-set.ts yaarian-backend:t051-h9a
    flock -w 7000 /tmp/yaarian-tests-b.lock npm run typecheck
    flock -w 7000 /tmp/yaarian-tests-b.lock npm run lint
    flock -w 7000 /tmp/yaarian-tests-b.lock npx --no-install tsx scripts/server-logs-search.test.ts
    flock -w 7000 /tmp/yaarian-tests-b.lock npx --no-install tsx ../../data/h4a-review2/forms.test.ts
    flock -w 7000 /tmp/yaarian-tests-b.lock node ../../data/h4a-review2/caller-address.mjs
    flock -w 7000 /tmp/yaarian-tests-b.lock node --import tsx --import ../../data/h4a-review2/probe.mjs scripts/try-server-logs.ts yaarian-backend:t051-h9a situations
    flock -w 7000 /tmp/yaarian-tests-b.lock node --import tsx --import ../../data/h4a-review2/stop.mjs scripts/try-server-logs.ts yaarian-backend:t051-h9a

Stock 3fa833fc passed, all four exited, one-off 1 line, backend 170, Postgres 216, Redis 25. Largest 13810 bytes, start counts 3/2/5 and one positive control line per service. try-out d799c33f passed. Typecheck and lint passed. Search 6/6. Opus standalone 3/8, see 962. Loopback caller test passed. The hooks now observe node:http since fetch was removed. 06083774 exited 1 with query 0, Redis and Postgres WebSocket NOT open and backend NOT under way after a 14 s delay on waiter four. 8287b38e exited 1 on message 8 SIGTERM without a stack trace.

From the repository root

    flock -w 7000 /tmp/yaarian-tests-b.lock node data/h4a-review2/forms.mjs
    flock -w 7000 /tmp/yaarian-tests-b.lock node data/h4a-review2/session-url.mjs
    flock -w 7000 /tmp/yaarian-tests-b.lock node data/h4a-review2/output.mjs
    flock -w 7000 /tmp/yaarian-tests-b.lock node data/h4a-review2/output.mjs throw
    flock -w 7000 /tmp/yaarian-tests-b.lock node data/h4a-review2/marks.mjs

Astra standalone 11/14, see 982. Session URL and both diagnostic tests passed, both simulated failures hid the mark. The CLI mark test passed all six cases.

## Images

Build one case at a time from repository root, using the first command with CASE for observe.mjs or the second with PLANT for Opus. Replace the selected case name with a row from its group. Run the third command from projects/yaarian before changing the tag. The stock image was never modified.

    flock -w 7000 /tmp/yaarian-tests-b.lock docker build --network=none --pull=false -t yaarian-backend:h4a-rev2-a --build-arg CASE=upgrade data/h4a-review2/image
    flock -w 7000 /tmp/yaarian-tests-b.lock docker build --network=none --pull=false -t yaarian-backend:h4a-rev2-a -f data/h4a-review2/image/Opus.Dockerfile --build-arg PLANT=unseen data/h4a-review2/image
    flock -w 7000 /tmp/yaarian-tests-b.lock npx --no-install tsx scripts/try-server-logs.ts yaarian-backend:h4a-rev2-a

| Group | Plant | Project suffix | Exit | Red lines by kind |
|---|---|---|---|---|
| New CASE | upgrade | b027c1fb | 1 | Raw upgrade peer only, caller address 5 |
| New CASE | startup | 03326056 | 1 | Health and cursor secret 2 on failed startup |
| New CASE | oneoff | d1356c1e | 1 | Wrong setting in wrapped base64, one-off 1 |
| New CASE | queryhex | 1a07d8f0 | 1 | Hex query 1 |
| Astra CASE | late | ebdb5f9c | 1 | Final SIGTERM User-Agent 1 |
| Opus PLANT | unseen | 0a526da2 | 1 | HTTP peer 100, install ID 18, handle 18, account ID 44, bio 17, message 22, report 5, wrong text 1 |
| Opus PLANT | params | 28d5f17a | 1 | Account ID 3, message 3 |
| Opus PLANT | url | e11835f1 | 1 | Account ID 2, wrong text 1, query 1 |
| Opus PLANT | headers | 51e41766 | 1 | User agent 106, XFF 106, Forwarded 106, invitation 18, session 85, wrong key 3 |
| Opus PLANT | error | 8d49b319 | 0 | None. The hook logs error fields without forcing a mark into them. No independent evidence of a marked error field. |

After the last case the review tag was removed by name. No full suite, log rotation stress, PostgreSQL configuration variants or full round 1 interruption matrix. No stock leak seen.

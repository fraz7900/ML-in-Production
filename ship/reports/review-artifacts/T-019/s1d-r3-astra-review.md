# T-019 slice 1d · D-120

Both heads fail. Stop for the human decision under D-120.

Apply s1d-r3-astra-103.patch on df54f5d. On 0b8bb42 apply both s1d-r3-astra-104.patch (1231 integration) and s1d-r3-astra-104-alert.patch (1232). Use git apply in an isolated snapshot. From projects/yaarian after npm ci --ignore-scripts and npm run build:shared run

    YAARIAN_DB_TESTS=1 npm run test -w @yaarian/backend -- src/join -t 'postcommit cleanup|a slow fallback' --maxWorkers=1

- 1231. An ended call commits pending/remove inside the deadline. Another transaction queues for the call lock during a 350 ms pause in that update. Once the decision commits, the second transaction owns the lock. The new clearTimeout also covers dispatch after commit in delivery.ts. The required cleanRoom transaction waits on SELECT FOR UPDATE in media.ts with no statement bound. PostgreSQL confirmed one blocked cleanup. The #104 webhook still had no response or removal call and the participant remained present. The same tests passed on d36a62b and b252ab4. Preserve rollback of expired decisions and keep required cleanup from blocking immediate removal.
- 1232. The two postpone statements each take less than their statement timeout. Together they exceed the outer deadline. The pending work survives, but the warning callback depends on winning the race. The already committed alert flag suppresses all later warnings. The test waited for transaction completion and retried. It passed on b252ab4. Keep warning delivery tied to a successful claim even when the response has already returned.

Both snapshots passed the locked install, typecheck, lint and YAARIAN_DB_TESTS=1 npm run test:m1. Shared 229, backend 224 and 248 respectively, mobile 319 with 10 todo. The original 1204 concurrency case still emits once. 1232 is a separate timeout path.

The original patches failed on both prior heads and matched the committed tests verbatim. The #104 test commit 93e3ea5 has the same stable patch ID as acf77d3. Only join-check.ts and test additions changed. Both round-2 patches passed on the new heads. Disabling the deadline guard caused delayed 600 ms final writes to commit done on both allowed and ignored paths with a 300 ms budget. Extending both fallback timeouts to 8 s reproduced the blocked upsert at 5.5 s. On the unchanged head a transient conflict released after 2.7 s left a pending removal and a delayed final write followed by a failed listing preserved the original target.

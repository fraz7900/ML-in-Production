# T-028 slice 3 independent review

All paths for tests below are relative to projects/yaarian/apps/mobile/__tests__. In a disposable copy, place the corresponding s3-astra-*.test.ts files there and use the locked Jest binary from apps/mobile with `--runInBand --no-cache s3-astra`. The numbers in test names are finding suffixes. Run 89 at 365951a, 95 at 6e0d8ab, 94 and open at 682c50f. The 1801 integration case in 94 shows the effect of the queue defect from 95. All 15 probe assertions across these files failed as expected.

GitHub heads matched. Diff bases were origin/main (merge base 3cd735d), 365951a and 6e0d8ab. Changed lines including tests were 315, 758 and 1831. Excluding tests and test support they were 106, 390 and 410 including 43 documentation lines on #94. No package or lockfile changes. No toggle mount added. V1 parser and socket defaults preserved. Production passes protocol 2 to the owner and uses that scope for both REST and socket. No mobile receipt logging, URL placement or storage found.

## D-111 inventory against origin/main

- consentSync.test.ts lines 75, 109, 129, 147 cover Y before X conflict, Y before two stale reconcile cases and held Y before fresh X. The pre-load flip test renames fixture references only.
- consentSyncD040Stronger.test.ts line 6 covers both parameters, held OFF, confirmed Y, then X or OFF. consentSyncRound1.test.ts line 82 uses three reads and one extra POST.
- clientSync.acceptance.test.ts lines 166 (A8 and distinct stale A8b), 631 and 655 (F14a/b), 674 and 692 (traces 1/2), 773, 778 and 800 (R2 cases 1/2/6). The new trace 2b at 711 misses the claimed ordering, see 1812. D-040 references and control comparisons remain.
- sessionScope.test.ts line 91 covers detached event, own X and attached Y. s2AstraGuards.test.ts line 14 covers 307 and late success. resource.test.ts lines 139–151 cover immediate writes and two reads.
- delta.test.ts compared with the original T-023 s1-r2-astra artifact. Lines 19, 45, 57, 75, 94, 110, 119, 138 and 171 adapt detached refresh, disable timing, burst, echo, retry, idle load, late rejection, expiry and ambiguous writes. Lines 36 and 156 preserve the two excluded outcomes.
- consentContract.test.ts covers fixtures, paths, protocols, malformed offers, wrong friendship, malformed errors and privacy. See 1809. consentReceipts.test.ts lines 35–100 cover event, read, write, echo, competing offers. Lines 105–222 cover loss, ordering, stale receipts, recovery and PUT replay. Lines 305–419 cover sessions, OFF, detach, 401/404, resync and restart. See 1801, 1803–1808 and 1810–1812 for uncovered cases.
- No other pre-existing test file changed. No unlisted assertion change found beyond equivalent fixture references. misc.test.ts has the same blob on both sides. scopeHarness.ts adds v2 fixtures and preserves default v1.

## Checks

At stack head npm ci --ignore-scripts, typecheck, lint and YAARIAN_DB_TESTS=1 npm run test:m1 passed after allowing network for installation and local DB tests. Shared 266, backend 177, mobile 408 passed with 10 todo.

Test-first samples in isolated copies using the locked dependencies. fc8799d failed 21 transport cases before 365951a. a17b17d and d1a2b3a could not import the new modules before b9b797f and b78d77f respectively. f596d79 failed two release tests before b86db7f. 2caef78 failed the detach probe before 06d02ac. Supplemental test commits 7d26701, 6e0d8ab, 527334a and 0ece370 followed implementation, including the production wiring checks.

Independent mutations in isolated copies. At 365951a removing the friendship check failed 1 of 22 transport cases. At 6e0d8ab removing the seen check failed 1 of 24 queue and resource cases. At 682c50f applying an unconfirmed incoming offer at a high revision failed 15 of 46 receipt, delta and wiring cases. All three unmodified selections passed.

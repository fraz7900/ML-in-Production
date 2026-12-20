# T-028 slice 2 round 1

Reviewed b626fe9..c71c45b7c55a1870d63588a184dcff91a20e37b1. HEAD and the local remote-tracking branch agreed. No applied migration changed.

## Repeat

From the repository root after the normal Yaarian install and shared build, run the following with the two saved reproduction files together and a fresh ignored path. The runner extracts only backend scratch copies and runs against isolated schemas. Read each results and probes.out file before cleanup. The probes are an insert for revision.test.ts and rely on its existing test helpers.

```sh
python3 ship/reports/review-artifacts/T-028/s2-astra-mutations.py data/recheck71
agent-scratch-clean data/recheck71
```

## Observations

- npm ci --ignore-scripts passed and reported 23 moderate advisories. Typecheck and lint passed. YAARIAN_DB_TESTS=1 npm run test:m1 passed with 222 shared, 133 backend and 246 mobile tests plus 15 mobile todos. The repository gate passed with 83 tests and one optional GPU skip.
- f5e200b failed 18 of 22 revision tests. Its later test corrections fix the expected profile default, remove an incorrect event expectation for unchanged settings and isolate the viewer's watermark from the writer's own changing revision.
- The migration test passed with 010 from main, 011 and a synthetic 012 no-op. Both event types and both live GETs are compared to the fixture after identifier normalization.
- The 12 additional cases ran against unchanged head backend sources with that migration sequence. Six failed. Probes 601, 602 (three variants) and 607 returned r5 instead of r3 with mine true, mutual false and warmedUp true. Probe 603 received mutual r5, off r4 and mutual r5 instead of off r4 then mutual r5. The other six passed, covering two real sessions, revoke before mark, revoke after delivery, concurrent warm-up, block and removed friendship. There is no unfriend endpoint on this head, so the removal case sets removed_at directly. The half-open test models stalled transport using a corked socket. The full-buffer case controls the server socket's bufferedAmount.
- Removing the subscription guard failed checks 1 and 1b. All 22 revision tests passed separately with each of three other changes. Suppressing own mutual events failed added probe 604 (empty stream). Removing the still-mutual guard failed 605 (r5 instead of r3). Sending a derived pair without marking it failed 606 (r3 after delivered r4 instead of r5).
- Settings writes compare JSONB under the account lock and reject a request revision. Consent marking holds both ordered account locks. The added code does no provider RPC under lock. Base rooms/routes.ts line 55 still awaits a media probe after lockCall. The ordinary mutual push and re-enable arrival channel remain as described by design section 1, fact 5. No additional raw toggle, revision in push, or sensitive error or log payload was observed in code review. The review did not establish a statistical timing bound.

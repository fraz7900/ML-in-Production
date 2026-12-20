# PR 86 Astra review, round 1

Reviewed d59ad6c80a7921517ddd2725e620347b91a4cf27 against f7adca0. FAIL.

* One mobile slice, no critical path, dependency change or deleted test. 462 lines of production TypeScript, 878 test lines and 198 fake lines added. Design +9/-5. Total 1,552 changed lines exceeds the protocol section 1 split threshold when counting tests and fakes. No assertion removed since b94238a. The two removed test lines were an unused import and a tuple spread replaced with destructuring.
* Isolated archives, Node 24. Committed lockfile, npm ci --ignore-scripts passed after registry access was enabled. npm reported 23 moderate advisories in the unchanged tree. npm run typecheck and npm run lint passed. First sandbox run of npm run test:m1 had network permission errors and an empty generated-config result. Rerun with local service access passed. Shared 214, backend 146, mobile 500 passed with 10 todo. Two CPU affinity limit for workspace checks.
* At b94238a all three controller suites failed to load because CallController was absent, zero assertions executed. At head 95/95 passed before and after mutation. See the exact single substitutions and first failing tests below. The stale-create success and failure cases both caught removal of launchedGen. D-112 off, accept identity, positive proof for join and late cleanup, eligibility 409 classification (301), failed join end (303), ordinary busy duplicate, peer filtering and post-destroy dispatch checks all caught mutations.
* To reproduce, copy p2b-astra-repro.test.ts to apps/mobile/__tests__ and run ../../node_modules/.bin/jest --runInBand p2b-astra-repro from apps/mobile after the shared build. The file passed mobile typecheck and lint. Nine tests failed on head. Three controls passed on head and failed individually on the listed 506 mutations. Use -t F-T-015-5NN to select an ID. The fake media boundary establishes join dispatch, not physical capture.
* Scope excludes 2c reads, buffering, token retries, consumed intent and connected predicate, 2d native media and D-113 adapter, 2e session/UI wiring and 2f D-114 device-only storage. Recheck the join and sign-out fences before wiring. Keep Accept off until Backend A. The phase plus AbortController reference currently distinguishes ordinary non-reentrant slots, but is not a generation if future work repeats a phase within one slot. The design's ending transition is absent. Invalidate and detach before calling abort, release or observers.

## Probe outcomes on head

501. Held timers at equality. Accept sent once and left the overlay visible. Caller hang-up sent cancel and ended cancelled with the overlay visible.
502. Network rejection at 10,000 ms gave unavailable with the overlay visible.
503. Synchronous subscribers replaced A during state notification. With Accept disabled, accepted creation A entered joining for incoming B. With Accept enabled, A's intent sent accept and joined B. Closing on joining also launched one join with an already aborted signal.
504. An abort callback replayed the same hang-up and sent two ends. A terminal subscriber started one create during destroy.
505. The 33rd distinct busy ring evicted the first. Replaying it sent decline 34.
506. The unmodified suite let each of three independent mutations pass. Added controls catch B becoming active on A's late handle, intent loss on a hint, and a refusal beating expiry. The additional staleAcceptState mutant also survived, but the strict adapter cannot return a true marker with a non-accepted state. No finding for that mutant.

## Mutation procedure and results

Run one replacement at a time in apps/mobile/src/calls/CallController.ts in a disposable copy. Run ../../node_modules/.bin/jest --runInBand callController from apps/mobile, restore pristine source between runs. For the three added controls use --runInBand p2b-astra-repro -t 506. Columns give label, exit code, test counts and first failure.

```python
for label,old,new in [
 ('control','', ''),
 ('createGen','this.gen === launchedGen && ', ''),
 ('acceptSwitch','!this.deps.acceptEnabled || ', ''),
 ('marker','view.acceptedByThisSession !== true','false'),
 ('identity','!matchesIdentity(call, accepting) || ', ''),
 ('lateMarker',' && view.acceptedByThisSession === true',''),
 ('expiry','this.deps.now() >= slot.deadlineMs','this.deps.now() > slot.deadlineMs'),
 ('busy','this.declined.has(call.id)','false'),
 ('blockPeer','event.accountId === slot.peerId','true'),
 ('send','if (this.destroyed) return null;', ''),
 ('joinEnd','this.dispatchAction(joining.callId, "end");',''),
 ('lateJoin','if (this.isCurrent(joining)) this.move','if (true) this.move'),
 ('joinIdentity',' && this.slot.abort === slot.abort',''),
 ('acceptingHint','else if (slot.phase === "incomingRinging")','else if (slot.phase === "incomingRinging" || slot.phase === "accepting")'),
 ('acceptFailureDeadline','this.checkDeadlines();\n    if (!this.isCurrent(accepting)) return;',''),
 ('staleAcceptState','view.call.state === "accepted" && ',''),
 ('eligibility','if (failure.kind === "definitive")','if (false)'),
 ('control2','','')]:
 assert old in base
 p.write_text(base.replace(old,new,1))
```

```text
control 0 ['95 passed, 95 total'] []
createGen 1 ['2 failed, 93 passed, 95 total'] ['a stale create settling while the next attempt is starting › compensates the old reply and never binds it to the new attempt']
acceptSwitch 1 ['1 failed, 94 passed, 95 total'] ['accept gate (D-112) › sends no accept request with the rollout switch off, but decline still works']
marker 1 ['2 failed, 93 passed, 95 total'] ['incoming acceptance fails closed (F-T-015-101) › ends answeredElsewhere with zero media on an accepted reply with marker false (the losing session)']
identity 1 ['5 failed, 90 passed, 95 total'] ['mismatched accept reply (F-T-015-101/107) › tears down on another call id with no media and no action toward a foreign id']
lateMarker 1 ['2 failed, 93 passed, 95 total'] ["accept in flight, expiry, Close and compensation (F-T-015-102) › never ends the winner's call for an unmarked replay after Close"]
expiry 1 ['11 failed, 84 passed, 95 total'] ['incoming ring › releases the overlay when the ring expires locally with no socket event, live one ms before']
busy 1 ['2 failed, 93 passed, 95 total'] ['incoming ring › declines a distinct ring while busy exactly once, by its own id, without touching the slot']
blockPeer 1 ['1 failed, 94 passed, 95 total'] ['Block through the controller (F-T-015-110) › ignores block.applied for another account']
send 1 ['2 failed, 93 passed, 95 total'] ['session destruction › releases media, sends nothing afterwards and ignores later input']
joinEnd 1 ['2 failed, 93 passed, 95 total'] ['local failure teardown of an accepted call (F-T-015-303) › sends one deduplicated end for the proven caller after the join fails']
lateJoin 1 ['1 failed, 94 passed, 95 total'] ['joining and active › aborts the join signal and releases a late join handle immediately when the call is retired first']
joinIdentity 0 ['95 passed, 95 total'] []
acceptingHint 0 ['95 passed, 95 total'] []
acceptFailureDeadline 0 ['95 passed, 95 total'] []
staleAcceptState 0 ['95 passed, 95 total'] []
eligibility 1 ['10 failed, 85 passed, 95 total'] ['accept failures (F-T-015-301) › tears down with the real reason on a no_mutual_consent refusal']
control2 0 ['95 passed, 95 total'] []
joinIdentity 1 ['1 failed, 8 skipped, 2 passed, 11 total'] ["F-T-015-506 controls for surviving mutations › releases A's late join while B is also joining"]
acceptingHint 1 ['1 failed, 8 skipped, 2 passed, 11 total'] ['F-T-015-506 controls for surviving mutations › keeps intent pending across a bare accepted hint']
acceptFailureDeadline 1 ['1 failed, 8 skipped, 2 passed, 11 total'] ['F-T-015-506 controls for surviving mutations › expires before applying a definitive accept refusal']
control2 0 ['8 skipped, 3 passed, 11 total'] []
```

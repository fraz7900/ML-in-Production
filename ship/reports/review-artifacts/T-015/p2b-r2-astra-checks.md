# PR 86 round 2 delta review

FAIL at 4f6f6a5de6332481a7bde8c4644505f689f4e474 against d59ad6c. Node 24.21.0, two cores per run, serial Jest. The first sandbox install failed DNS. A clean archive of projects/yaarian at the reviewed head passed npm ci --ignore-scripts (23 moderate advisories in unchanged dependencies), npm run typecheck, npm run lint and npm run test:m1. Shared 214, backend 146, mobile 513 passed with 10 todo.

The 7f28617 commit added only the saved reproduction. Blob ea77e8e30cb0407014ff227d4b41a8907ab6280b matches at head. Replaying with the 7f28617 controller gave 9 failures and 3 passing controls. At head 12/12 passed. The only change to existing tests adds a 40-retirement test. No deletions or weakened assertions.

## Reproduction

In a disposable mobile copy after the shared build, copy p2b-r2-astra-repro.test.ts into __tests__ and run ../../node_modules/.bin/jest --runInBand p2b-r2-astra. The file passed TypeScript and ESLint. On d59ad6c the start control and 501 fail. At head 501, 505 and 522 fail. The latter two previously passed. The clock-skew case uses the strict shared RingingCall parser. The time delta is between local receipt and the server stamp, with the full allowed 120 s between createdAt and ringExpiresAt. The teardown probe observes the media port release boundary.

501 still sends at equality when notification crosses the deadline, even though both original entry-at-equality cases pass. Recheck the deadline and captured transition after notifying. For 505 retain the absolute deadline when retiring a ring. For 522 prevent callbacks from seeing an already reusable slot while active media still awaits release. The duplicate-end and destroy-dispatch problems in 504 are fixed.

## Mutation checks

Run ../../node_modules/.bin/jest --runInBand callController after one substitution at a time in src/calls/CallController.ts. Restore pristine source between mutations. The first block uses p2b-astra-checks.md, adapting busy to replace this.isRemembered(this.declined, call.id) with false and joinIdentity to replace this.slot?.epoch === slot.epoch with this.slot?.phase === slot.phase. The staleAcceptState survivor remains unreachable through the strict marked adapter. Each of the three 506 controls independently caught its corresponding mutant.

For 521, run the saved reproduction with -t 521. Each substitution below survives the 108 committed tests and fails just its corresponding added control.

* startGuard removes if (attempt === null) return; . A type-safe variant changes the move return condition to this.slot === stored || stored.phase === "outgoingStarting". Both yield one create after synchronous Close instead of zero.
* retiredWindow replaces MAX_CALL_RING_TIMEOUT_SECONDS * 1000 with 1. After another retirement, replay enters incomingRinging instead of idle.
* busyWindow changes the third argument to remember(this.declined, ...) to this.deps.now()+1. After another busy ring, replay sends a third decline.

B69 removes if (accepting === null) return; . The process crashes in onAcceptFailure via isCurrent reading null. This detects a fault but provides no failing assertion. A type-safe variant changes only the move return condition to this.slot === stored || stored.phase === "accepting". With -t 503 the transfer test at line 65 sees one accept for A instead of zero. This clean failure establishes coverage of the effect. The boundGuard and joiningGuard rows remove the bound !== null conjunction and joining null return respectively. The createFailureDeadline row removes the checkDeadlines call from onCreateFailure. The final run restores the original controller.

```text
control 0 Tests:       108 passed, 108 total []
createGen 1 Tests:       2 failed, 106 passed, 108 total ['  ● a stale create settling while the next attempt is starting › compensates the old reply and never binds it to the new attempt']
acceptSwitch 1 Tests:       1 failed, 107 passed, 108 total ['  ● accept gate (D-112) › sends no accept request with the rollout switch off, but decline still works']
marker 1 Tests:       2 failed, 106 passed, 108 total ['  ● incoming acceptance fails closed (F-T-015-101) › ends answeredElsewhere with zero media on an accepted reply with marker false (the losing session)']
identity 1 Tests:       5 failed, 103 passed, 108 total ['  ● mismatched accept reply (F-T-015-101/107) › tears down on another call id with no media and no action toward a foreign id']
lateMarker 1 Tests:       2 failed, 106 passed, 108 total ["  ● accept in flight, expiry, Close and compensation (F-T-015-102) › never ends the winner's call for an unmarked replay after Close"]
expiry 1 Tests:       15 failed, 93 passed, 108 total ['  ● incoming ring › releases the overlay when the ring expires locally with no socket event, live one ms before']
busy 1 Tests:       3 failed, 105 passed, 108 total ['  ● incoming ring › declines a distinct ring while busy exactly once, by its own id, without touching the slot']
blockPeer 1 Tests:       1 failed, 107 passed, 108 total ['  ● Block through the controller (F-T-015-110) › ignores block.applied for another account']
send 1 Tests:       2 failed, 106 passed, 108 total ['  ● session destruction › releases media, sends nothing afterwards and ignores later input']
joinEnd 1 Tests:       2 failed, 106 passed, 108 total ['  ● local failure teardown of an accepted call (F-T-015-303) › sends one deduplicated end for the proven caller after the join fails']
lateJoin 1 Tests:       2 failed, 106 passed, 108 total ['  ● joining and active › aborts the join signal and releases a late join handle immediately when the call is retired first']
joinIdentity 1 Tests:       1 failed, 107 passed, 108 total ["  ● F-T-015-506 controls for surviving mutations › releases A's late join while B is also joining"]
acceptingHint 1 Tests:       1 failed, 107 passed, 108 total ['  ● F-T-015-506 controls for surviving mutations › keeps intent pending across a bare accepted hint']
acceptFailureDeadline 1 Tests:       1 failed, 107 passed, 108 total ['  ● F-T-015-506 controls for surviving mutations › expires before applying a definitive accept refusal']
staleAcceptState 0 Tests:       108 passed, 108 total []
eligibility 1 Tests:       10 failed, 98 passed, 108 total ['  ● accept failures (F-T-015-301) › tears down with the real reason on a no_mutual_consent refusal']
control2 0 Tests:       108 passed, 108 total []
startGuard 0 Tests:       108 passed, 108 total []
B69 1 TypeError: Cannot read properties of null (reading 'epoch') []
boundGuard 1 Tests:       1 failed, 107 passed, 108 total ["  ● F-T-015-503 synchronous observer invalidation during move › cannot use A's accepted creation to join incoming B with Accept off"]
joiningGuard 1 Tests:       1 failed, 107 passed, 108 total ['  ● F-T-015-503 synchronous observer invalidation during move › does not join after a synchronous Close on the joining notification']
retired 1 Tests:       2 failed, 106 passed, 108 total ['  ● incoming ring › remembers more than 32 retired calls for the whole ring window']
retiredWindow 0 Tests:       108 passed, 108 total []
busyWindow 0 Tests:       108 passed, 108 total []
createFailureDeadline 1 Tests:       1 failed, 107 passed, 108 total ['  ● F-T-015-502 expires before applying a create failure at 10 s']
postControl 0 Tests:       108 passed, 108 total []
```

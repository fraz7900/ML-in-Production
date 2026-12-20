# PR 86 D-118 narrow delta review

Compared 4f6f6a5 through 04f2bd4418db2830a350f6156d227c2652e7fd0f. The only production change is 11 additions and 9 deletions in CallController.ts. Both test files are additions. No earlier test changed. The saved round-2 reproduction differs from the test-first ddf4a2f file by one final blank line only. Git diff --check passed.

## Replay

Used a clean archive of projects/yaarian at head, Node 24.21.0, two CPUs per run and serial Jest. In a disposable mobile copy with the saved round-2 test, the ddf4a2f controller failed 501, 505 and 522. All three 521 controls passed there as expected for test-coverage findings. On restored head, the 12 original and six round-2 probes passed. The three additional p2b-r3-astra-extra.test.ts probes passed, including a replay after an actual transition to active, two subsequent retirements and a clock advance to one millisecond before A's absolute deadline. These checks use the media port boundary. Native track stop is outside slice 2b.

## Mutation evidence

Run ../../node_modules/.bin/jest --runInBand 'callController|p2b-r2-astra' from the disposable apps/mobile copy after the shared build. Restore pristine source before each mutation. Use the substitutions from p2b-astra-checks.md and p2b-r2-astra-checks.md, with the following details for this head.

* 501. Remove line 114 alone and the final millisecond test observes one POST and no expiry. Remove line 115 alone and the same test sees one POST despite expiry. Letting an expired subscriber install B also leaves B intact with zero POSTs on clean head.
* 505. Replace the retention timestamp at 278 with this.deps.now()+120000 and only the server-lead case fails. Clear ringEndMs when entering joining and the joined-call replay fails. Bound calls preserve ringEndMs when the live deadline clears. A stale matched create uses its reply's ringExpiresAt.
* 521. Remove the null-attempt return at 98 or allow outgoingStarting through move after replacement. Each produces one create instead of zero at reproduction line 26. Replace the expiry argument at 187 with this.deps.now()+1 and line 37 records A,B,A instead of A,B. Do the same independently at 278 and line 50 sees incomingRinging instead of idle. The latter also fails 505.
* 522. Reverse 282 and 283 and only line 73 fails, with Block before release. The extra active-call probe observes release completion, then Block, then end.
* 502–504 and 506. Original probes pass. createFailureDeadline, boundGuard, joiningGuard and all three 506 mutations still fail. For 506 remove lines 235–236 only for acceptFailureDeadline. Each 506 mutation fails exactly its own control. The abort callback cannot send a second end and destruction suppresses a reentrant start.
* B69 removal now throws in isCurrent. The type-safe accepting variant survives because the new independent epoch check rejects the stale slot before dispatch. This preserves 503. The previously documented staleAcceptState survivor still requires an impossible marked response. Neither survivor demonstrates a broken effect.
* Controls include all 116 controller tests, including the two new retention tests. The extra probes run separately. Below are label, exit code, selected failures and totals.

```text
ddf4a2f 1 ● F-T-015-505 retains a retired ID until ringExpiresAt with a 1 s server clock lead ● F-T-015-501 expires if the final millisecond elapses while notifying accepting ● F-T-015-522 releases active media before a same-peer Block initiated by an abort callback Tests:       3 failed, 3 passed, 6 total
control 0 Tests:       116 passed, 116 total
createGen 1 Tests:       2 failed, 114 passed, 116 total
acceptSwitch 1 Tests:       1 failed, 115 passed, 116 total
marker 1 Tests:       2 failed, 114 passed, 116 total
identity 1 Tests:       5 failed, 111 passed, 116 total
lateMarker 1 Tests:       2 failed, 114 passed, 116 total
expiry 1 ● F-T-015-501 delayed UI when a deadline has elapsed › expires before dispatching Accept at equality ● F-T-015-501 delayed UI when a deadline has elapsed › expires before a ringing caller can cancel ● F-T-015-502 expires before applying a create failure at 10 s ● F-T-015-506 controls for surviving mutations › expires before applying a definitive accept refusal ● F-T-015-501 expires if the final millisecond elapses while notifying accepting Tests:       16 failed, 100 passed, 116 total
busy 1 ● F-T-015-521 keeps a busy decline after time advances and another decline prunes the map ● F-T-015-505 declines a busy ring once throughout its window Tests:       4 failed, 112 passed, 116 total
blockPeer 1 Tests:       1 failed, 115 passed, 116 total
send 1 Tests:       2 failed, 114 passed, 116 total
joinEnd 1 Tests:       2 failed, 114 passed, 116 total
lateJoin 1 ● F-T-015-506 controls for surviving mutations › releases A's late join while B is also joining Tests:       2 failed, 114 passed, 116 total
joinIdentity 1 ● F-T-015-506 controls for surviving mutations › releases A's late join while B is also joining Tests:       1 failed, 115 passed, 116 total
acceptingHint 1 ● F-T-015-506 controls for surviving mutations › keeps intent pending across a bare accepted hint Tests:       1 failed, 115 passed, 116 total
acceptFailureDeadline 1 ● F-T-015-506 controls for surviving mutations › expires before applying a definitive accept refusal Tests:       1 failed, 115 passed, 116 total
staleAcceptState 0 Tests:       116 passed, 116 total
eligibility 1 Tests:       10 failed, 106 passed, 116 total
control2 0 Tests:       116 passed, 116 total
startGuard 1 ● F-T-015-521 suppresses create when Close supersedes outgoingStarting before dispatch Tests:       1 failed, 115 passed, 116 total
startTyped 1 ● F-T-015-521 suppresses create when Close supersedes outgoingStarting before dispatch Tests:       1 failed, 115 passed, 116 total
B69 1 ● F-T-015-503 synchronous observer invalidation during move › never transfers A's accept intent to B TypeError: Cannot read properties of null (reading 'epoch') Tests:       1 failed, 115 passed, 116 total
B69typed 0 Tests:       116 passed, 116 total
boundGuard 1 ● F-T-015-503 synchronous observer invalidation during move › cannot use A's accepted creation to join incoming B with Accept off Tests:       1 failed, 115 passed, 116 total
joiningGuard 1 ● F-T-015-503 synchronous observer invalidation during move › does not join after a synchronous Close on the joining notification TypeError: Cannot read properties of null (reading 'callId') Tests:       1 failed, 115 passed, 116 total
retired 1 ● F-T-015-505 retains a retired ID until ringExpiresAt with a 1 s server clock lead ● F-T-015-521 keeps a retired ID after time advances and another retirement prunes the map Tests:       6 failed, 110 passed, 116 total
retiredWindow 1 ● F-T-015-505 retains a retired ID until ringExpiresAt with a 1 s server clock lead ● F-T-015-521 keeps a retired ID after time advances and another retirement prunes the map Tests:       2 failed, 114 passed, 116 total
busyWindow 1 ● F-T-015-521 keeps a busy decline after time advances and another decline prunes the map Tests:       1 failed, 115 passed, 116 total
createFailureDeadline 1 ● F-T-015-502 expires before applying a create failure at 10 s Tests:       1 failed, 115 passed, 116 total
fixedWindow 1 ● F-T-015-505 retains a retired ID until ringExpiresAt with a 1 s server clock lead Tests:       1 failed, 115 passed, 116 total
dropAfterJoin 1 ● retired call ids are remembered until the call's own ring deadline › a call that was accepted and joined is not reopened by a replayed ring after Close and dismiss Tests:       1 failed, 115 passed, 116 total
postEmitDeadline 1 ● F-T-015-501 expires if the final millisecond elapses while notifying accepting Tests:       1 failed, 115 passed, 116 total
postEmitCurrent 1 ● F-T-015-501 expires if the final millisecond elapses while notifying accepting Tests:       1 failed, 115 passed, 116 total
abortFirst 1 ● F-T-015-522 releases active media before a same-peer Block initiated by an abort callback Tests:       1 failed, 115 passed, 116 total
postControl 0 Tests:       116 passed, 116 total
```

## Workspace checks

PASS at 04f2bd4. npm ci --ignore-scripts passed with registry access after sandbox DNS failure. The unchanged lockfile reported 23 moderate advisories. npm run typecheck and npm run lint exited zero. The first sandboxed npm run test:m1 failed with denied local connections and an empty generated configuration. With local service access the full command exited zero. Shared 214, backend 146 and mobile 521 passed, with 10 mobile todo. No tests were excluded.

For the three extra probes, copy p2b-r3-astra-extra.test.ts into the disposable mobile __tests__ directory and run ../../node_modules/.bin/jest --runInBand p2b-r3-astra. The combined original, round-2 and extra probe run passed 21 of 21. No new findings. The restored controller matched the reviewed source byte for byte.

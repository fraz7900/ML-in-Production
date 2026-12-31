# T-027 round 1, Astra A

Both slices FAIL. See result.json for the IDs, locations, classifications, evidence and repairs. This directory is in the review worktree. The two generated test files include the fixture setup from unfriend.test.ts and f5App.test.ts. Their numbered tests correspond to the last three digits of the finding IDs. Each can also run beside the original tests in apps/mobile/__tests__. The files named chat.ts and phone.ts are the reviewer additions before prepending that setup.

## Reproduce

Use the assigned worktree on 2bff42b22 with the existing dependencies and built shared package. The shared build was run once before any tests under the B lock. Run the following from the worktree root to refresh the scratch copy if needed. The copy links to installed dependencies in this worktree.

```
python3 data/unfriend-app-review/prepare.py
```

From data/unfriend-app-review/apps/mobile run

```
flock -w 7000 /tmp/yaarian-tests-b.lock npm test -- --maxWorkers=2 --runTestsByPath __tests__/chatReview.test.ts __tests__/phoneReview.test.ts __tests__/unfriend.test.ts __tests__/unfriendAskAgain.test.ts
```

Observed 9 failing numbered probes and 41 passing tests (19 additional probes and 22 original tests). For a comparison, give prepare.py the argument first or base to copy the changed app source from 58ae7fadc or bcc3633a8. Run just phoneReview.test.ts with -t '365:|367:' under the same lock. On both earlier versions 365 passes and 367 fails. Run prepare.py without arguments to return the copy to the reviewed source. No production files changed.

## Checks

- 553 passed in unfriend, unfriendAskAgain, f5App, f5bApp, f5cApp, walk, suspended, pleaseUpdate, unknownFields, openChatGone, a7nReportAndBlock and blockConfirmSpoken. Jest reported one forced worker exit after this run.
- 109 passed in lookWalkLight, lookWalkDark, lookPeople, p2LandByAnswer, questionGuards, handleBookSession and a7rSearchProfile.
- Independently injected each fault below into the copy using the corresponding single argument of prepare.py. Each run resets the source first. The first six ran against unfriend, the last three against unfriendAskAgain.

| Argument | Fault | Failed tests |
|---|---|---:|
| skip | First tap sends | 7 |
| retain | Omit removed-ID record | 4 |
| lose | Treat unknown as success | 2 |
| gone | Use generic gone text | 3 |
| twice | Omit send lock | 1 |
| old | Clear removed IDs on every list response | 3 |
| accepted | Ignore friends check | 5 |
| pending | Ignore incoming pending | 1 |
| late | Drop post-await freshness check | 1 |

The seven older test files keep their assertions. The three f5 fixture changes now include actual friendships for accepted cases. The four others add steps or method coverage. The new call test uses no session token in its direct ChatScreen mount. Probe 369 supplies one and simulates an event queued across the overlay change. Calls are off for rollout.

No full suite, lint, typecheck, live server, real devices, real calls, native screen readers or pixel measurements. Font scaling, accessibility announcements, AppState, call state and transport were simulated. The final scratch src tree compared identical to the worktree src tree.

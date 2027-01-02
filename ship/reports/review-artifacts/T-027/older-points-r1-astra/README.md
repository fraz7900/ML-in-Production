# T-027 reviewer A

For the head reproductions place zz-older-send.test.ts and zz-older-notice.test.ts beside unfriend.test.ts in projects/yaarian/apps/mobile/__tests__ and run from projects/yaarian/apps/mobile after the shared build.

    flock -w 7000 /tmp/yaarian-tests-b.lock npx --no-install jest --maxWorkers=2 --runTestsByPath __tests__/zz-older-send.test.ts __tests__/zz-older-notice.test.ts

Four failures on c7c7ff3a8 cover three findings. The remove and success cases leave the 429 line standing. The gone and pending history cases count three requests instead of two. The other four cases pass.

For comparisons, place the remaining zz-older files alongside the first two. The base wrappers substitute only the relevant base module with imports adjusted for its test location. The proposal wrapper substitutes a test copy of ChatScreen that resets failedSend on each notice clear. Run named paths only.

    flock -w 7000 /tmp/yaarian-tests-b.lock npx --no-install jest --maxWorkers=2 --runTestsByPath __tests__/zz-older-base-send.test.ts __tests__/zz-older-base-notice.test.ts __tests__/zz-older-proposal.test.ts

Only the original faults fail on base (no clear and failed silent history). All four proposal cases pass.

    flock -w 7000 /tmp/yaarian-tests-b.lock npx --no-install jest --maxWorkers=2 --runTestsByPath __tests__/zz-older-matrix.test.ts __tests__/zz-older-overlap.test.ts __tests__/zz-older-lists.test.ts

These controls pass. The matrix covers all six completion orders and eight success/failure assignments, with and without a history failure. The loader cases include stale results after disposal and reuse. The list cases combine late removal success with a stale list followed by the same, a replacement or no friendship.

The numbered wrappers run the PR tests against one fault at a time. 533 and 536 use the base component and store. 535 omits the new closedAt write. 537 restores the old effect. 546 omits the closedAt filter.

    flock -w 7000 /tmp/yaarian-tests-b.lock npx --no-install jest --maxWorkers=2 --runTestsByPath __tests__/zz-older-533.test.ts __tests__/zz-older-535.test.ts __tests__/zz-older-536.test.ts __tests__/zz-older-537.test.ts __tests__/zz-older-546.test.ts --testNamePattern='533:|535:|536:|537:|546:'

Each named test fails on its corresponding fault. Omitting the filter also fails 535. Move the temporary files back out of __tests__ after replay.

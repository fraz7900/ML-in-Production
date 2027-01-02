# T-027 delta review A

Replay at 278269261388db68becda855b7bdccd20873ec60. Place copies of the saved zz-older-* files beside unfriend.test.ts. Run each command separately in projects/yaarian/apps/mobile with the shared build present. The Python files document how the test copies were generated. No changes to production files are needed.

Head passed 187 cases. The filter omits O7 (unrelated list walks) and the accepted 578 case.

    flock -w 7000 /tmp/yaarian-tests-b.lock npx --no-install jest --maxWorkers=2 --runTestsByPath __tests__/zz-older-send.test.ts __tests__/zz-older-matrix.test.ts __tests__/zz-older-notice.test.ts __tests__/zz-older-overlap.test.ts __tests__/zz-older-o.test.ts __tests__/unfriend.test.ts __tests__/loaderStore.test.ts --testNamePattern='^(?!.*(?:O7:|pending silent history))'

All nine additional cases passed.

    flock -w 7000 /tmp/yaarian-tests-b.lock npx --no-install jest --maxWorkers=2 --runTestsByPath __tests__/zz-older-edges.test.ts --verbose

Four expected failures. The previous ChatScreen leaves the 429 notice in both clearing cases. The previous loader makes a third call and throws at .then. Using friends.data loses said in 535. The prior 535 passes that same fault.

    flock -w 7000 /tmp/yaarian-tests-b.lock npx --no-install jest --maxWorkers=2 --runTestsByPath __tests__/zz-older-red576.test.ts __tests__/zz-older-red577.test.ts __tests__/zz-older-red568.test.ts __tests__/zz-older-prior535.test.ts --testNamePattern='576:|577:|535:'

With the fallback promise, only the previous loader fails. The assertion reports three calls against two expected.

    flock -w 7000 /tmp/yaarian-tests-b.lock npx --no-install jest --maxWorkers=2 --runTestsByPath __tests__/zz-older-head577.test.ts __tests__/zz-older-old577.test.ts --testNamePattern=577:

Replacing Math.max with the last failure number fails only the no-clear case.

    flock -w 7000 /tmp/yaarian-tests-b.lock npx --no-install jest --maxWorkers=2 --runTestsByPath __tests__/zz-older-max.test.ts --testNamePattern=576:

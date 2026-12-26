# A7u Astra S at 652270b8

Keep this directory at data/a7u-S in the assigned review worktree with mobile dependencies present. From projects/yaarian build with npm run build:shared. From apps/mobile use one command at a time.

```sh
../../node_modules/.bin/jest --config ../../../../data/a7u-S/jest.config.js --runInBand --no-cache --forceExit 'a7u-S/(q/empty|o/lift).test'
../../node_modules/.bin/jest --config ../../../../data/a7u-S/jest.config.js --runInBand --no-cache --forceExit --testTimeout=180000 'a7u-S/(extra|o/session|o/remount|o/queue|bursts|q/o_.*).test'
../../node_modules/.bin/jest --config ../../../../data/a7u-S/jest.config.js --runInBand --no-cache --forceExit 'a7u-S/(counter|q/real|q/friends|draft|keys|o/pages|q/once).test'
```

The first command deliberately fails for F-T-048-579 and F-T-054-73. The separate sign-out case in lift is a passing control. empty.log and final.log record the failures. The second command is replay.log with the two earlier reviewers' tests unchanged. For the base product control use FAULT=base before the command with base.config.js in place of jest.config.js. compare.py in this folder generated that transform from the seven product files at d39141f3 and HEAD, run from the repository root. The tests use local React and simulated replies. No calls or practice were enabled.

From the repository root python3 data/a7u-S/series.py runs all individual faults sequentially. faults.log records name, Jest exit code and presence of the application marker. Each individual log starts with the loaded mutation. Only the four named suites ran on faults. touched.log includes the walk on clean code. The shared build succeeded and type.log records the mobile typecheck.

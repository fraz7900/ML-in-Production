# T-055 A14 review probes, 2026-12-26

Copy this directory to data/astra-a14 in a worktree at da1d7c6a. The shared sources there match 43390d9d. Use the existing lockfile installation. Run npm run build:shared from projects/yaarian, then run the following from data/astra-a14, one at a time.

```
node contact.test.mjs
node rules.mjs
../../projects/yaarian/node_modules/hermes-compiler/hermesc/linux64-bin/hermesc -O -emit-binary -out android.hbc android.js
TESTS=a14 ../../projects/yaarian/node_modules/.bin/jest --config jest.config.js --runInBand
FAULTS=fixes TESTS=a14 ../../projects/yaarian/node_modules/.bin/jest --config jest.config.js --runInBand -t 'during the POST|future prompt|and a chip'
TESTS=a7Fixes,b5Fixes,b7Fixes,b8Guards,bio,question,questionGuards,sessionBinding,unknownFields,walk ../../projects/yaarian/node_modules/.bin/jest --config jest.config.js --runInBand
FAULTS=noSelf,wrongWord,deadWord,noFormBio,deadClear,order TESTS=walk,bio,b5Fixes,b7Fixes,b8Guards,question,questionGuards ../../projects/yaarian/node_modules/.bin/jest --config jest.config.js --runInBand
FAULTS=onlyTea,noCollapse TESTS=walk,bio,b5Fixes,b7Fixes,b8Guards,question,questionGuards,a7Fixes,sessionBinding,unknownFields ../../projects/yaarian/node_modules/.bin/jest --config jest.config.js --runInBand
FAULTS=onlyTea TESTS=a14 ../../projects/yaarian/node_modules/.bin/jest --config jest.config.js --runInBand -t 'ten previews'
```

contact.log has 8 expected failures and 3 controls. rules.log covers strictness, timings and the Expo transform on Node. The historic inputs are git show copies of packages/shared/src files at the commit in each filename. h.txt is the local hermesc -dump-bytecode output for hermes.js. The compiler has no VM. The Node and compiler tests cannot establish runtime parity.

probe.log has 16 expected failures and 6 passing controls. For F-T-055-151 use -t 'future prompt', for 152 use -t 'late list cannot reopen', for 153 use -t '201st'. The last test models the oldest 200 rows from b1 at 6296d1a4. The other tests use a simulated server and actual app HTTP client, React reconciler and host callbacks. In the three batching probes no render intervenes between two callbacks. That timing has not been verified on a phone. fixes.log shows seven passing checks with three in-memory changes only. No source edit is required.

The Jest configuration and transformer adapt T-055/opus-r2. loaded.txt records replacements in separate Jest projects using separate caches. touched.log is the unmodified app. faults.log shows five faults caught in seven suites per fault. The setup miss is known. more.log shows two missed faults in ten suites per fault. ten.log shows the new check catching onlyTea. Jest warns about passWithNoTests in the workspace preset. Suite and test counts are recorded in each log.


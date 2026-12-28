# T-056 A1 Astra review at b87021e4

From the worktree root, with scratch at data/t056a1-a and dependencies already present, run these commands. The first three checks and the scratch build passed. The baseline ran 686 tests in 11 files.

```sh
cd projects/yaarian
npm run test -w @yaarian/shared -- --no-fsModuleCache
npm run typecheck -w @yaarian/shared
node_modules/.bin/eslint packages/shared
node_modules/.bin/tsc -p packages/shared/tsconfig.build.json --outDir ../../data/t056a1-a/dist
cd ../..
node data/t056a1-a/check.mjs
```

From the worktree root, run each command below separately after entering the package. Each process transforms files.ts once in memory, prints PLANTED with the actual replacement and exits without changing the source. No fault persists into the next run.

```sh
cd projects/yaarian/packages/shared
FAULT=dot ../../node_modules/.bin/vitest run --no-fsModuleCache --config ../../../../data/t056a1-a/faults.mjs --configLoader native
FAULT=digits ../../node_modules/.bin/vitest run --no-fsModuleCache --config ../../../../data/t056a1-a/faults.mjs --configLoader native
FAULT=lower ../../node_modules/.bin/vitest run --no-fsModuleCache --config ../../../../data/t056a1-a/faults.mjs --configLoader native
FAULT=trim ../../node_modules/.bin/vitest run --no-fsModuleCache --config ../../../../data/t056a1-a/faults.mjs --configLoader native
FAULT=coerce ../../node_modules/.bin/vitest run --no-fsModuleCache --config ../../../../data/t056a1-a/faults.mjs --configLoader native
FAULT=punctuation ../../node_modules/.bin/vitest run --no-fsModuleCache --config ../../../../data/t056a1-a/faults.mjs --configLoader native
FAULT=lostCase ../../node_modules/.bin/vitest run --no-fsModuleCache --config ../../../../data/t056a1-a/faults.mjs --configLoader native
FAULT=last ../../node_modules/.bin/vitest run --no-fsModuleCache --config ../../../../data/t056a1-a/faults.mjs --configLoader native
```

| Fault | Result |
|---|---|
| dot, digits, last | Each passed 686/686. UploadKey accepted a dot, excluded zero, or required final g respectively. |
| lower, trim | Each failed one test, files.test.ts lines 27 and 30 respectively. |
| coerce, punctuation | Each passed 686/686. FileId accepted an array or allowed punctuation respectively. |
| lostCase | Failed files.test.ts line 12. The generated id contained uppercase letters in this run. |

The probe runs on the unmodified scratch build. It compares every opaque body length from 22 to 64, every prompt enum value and a generated installation UUID against the two new schemas. It also checks 1000 generated keys and every position of a key and minimum file body against 256 byte values and six Unicode cases. Node validates the header locally. No network or database is involved.

# T-052 S5 fix 1, F-T-052-1380

The port is confined to `src/lock-sites.erase-key.test.ts` and `src/lock-sites.ts`. Base `938cfa68522051c42415e83771f3d740f80777a6`. Red commit `34de38ac`. Fix head `aff974315237ff9870a47163804bb6206e9ee1e1`. The two-file `git diff --exit-code` against `a355809168a9d0f0adf8c6f4154e7d36acfcdecf` is empty.

## Red cases

`red.log` and `fault.log` each show 11 assertion failures and one pass. The planted fault removes only the new rule at load time and prints a marker. The rejection cases that fail without the rule are:

- The helper alone in a route, after a row lock, after the pair keys, before the pair keys, and under an alias.
- The helper in `safety/routes.ts`, `calls/routes.ts`, and `consent/off.ts`.
- The helper hidden from the scanner's function inventory, changed to take a shared key, or changed to take `(hi, lo)`.

Each rejection receives an empty list for the new rule. The unchanged production sources pass on both runs because they should have no violations of that rule.

## Review probes

All three reviewer probes pass, 11 tests in total (`probes.log`). As approved, the scratch copies of `read.test.ts` and `route.test.ts` assert that a violation names the modified file. The S6c rule reports these wrong uses under `T-052 lockErasePair`, while the original assertions required `S0-9` and `S0-11` labels. Their source modifications and the `scan.test.ts` probe were preserved. The scratch Vite config resolves their original `@src` imports.

## Scoped checks

`scoped.log` shows 540 passes across 19 files, including all 12 new regression cases and the call-step suite. The S0 inventory logged 75 sites and zero violations. Backend typecheck and Yaarian lint passed with the old `src/data` copies excluded. The full backend suite, workspace-wide typecheck, and repository-wide `scripts/check.sh` were outside this run. No guard database was created because this scope did not include the map guard.

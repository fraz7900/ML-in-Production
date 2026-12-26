# T-055 round 1, fresh Opus: probes

Head 9c3f2cbf, after `npm --prefix projects/yaarian run build:shared`. Everything runs from the root of the folder. No tracked file is changed.

- `rules.mjs`: what the rules for the bio take and refuse. `node data/t055-opus-r1/rules.mjs`
- `contract.mjs`: missing, null, empty, unknown; replies with a bio that is no longer allowed; time. `node data/t055-opus-r1/contract.mjs`
- `probe.test.ts`: the real app root: unknown questions, "Edit your profile", what holds.
- `late.test.ts`: answers that are held back: savings, lists of friends, the builder's guards with an answer for each reader.
- `faults.js`, `faulty.js`: changes put into the source in memory. `fixes` are suggested repairs. `loaded.txt` lists each one that was really put in; each has its own `cache/<name>`.
- `hermes-regex.js`: the patterns, compiled with hermesc, not run.

One run: `TESTS=probe,late FAULTS=none projects/yaarian/node_modules/.bin/jest --config data/t055-opus-r1/jest.config.js --maxWorkers=4 --verbose`
Red at head on purpose: 8 of `probe`, 3 of `late`. With `FAULTS=fixes`: 3 and 2 stay red (what the repairs do not cover).

Logs: `probe2.log` (the last run of the probes), `faults-b3.log`, `faults-b4.log`, `fault-tab.log` (`editNotClosedByTab` again; its lines in `faults-b3.log` are errors of loading), `head.log`, `shared.log`, `typecheck.log`, `lint.log` (its 38 errors are all in ignored scratch of an older review; the tracked folders alone are clean).

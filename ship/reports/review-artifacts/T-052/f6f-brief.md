# F6f: the command tests run on a clean checkout (T-052 E6)

Opus read `1155aa46..10feaa11241e65f13742db62d14a9427874803a7`: no gating fault in the product, FAIL on 730. Astra: PASS at the same head.
Evidence: `f6e-o/` (`t052.json`, `REPLAY.md`, `clean.mjs`, `clean.log`, `repair.mjs`, `repair.config.mjs`). Checked by the orchestrator: true.
Branch `agent/T-052-f6f-clean-checkout` from that head. Files: `services/backend/src/safety/erase/{f6b,f6d,closings}.test.ts`, one new test
file `f6f.test.ts` there, `services/backend/src/build.test.ts`, `services/backend/README.md`. **No product code.**

| Id | What must be true afterwards |
|---|---|
| F-T-052-730 (MAJOR) | On a clean checkout without `dist/` all tests of `src/safety/erase` are green. The three tests that start `dist/safety/erase/main.js` start `src/safety/erase/main.ts` with `node --import tsx`, the symlink case too (a link named `main.ts`). Every assertion stays. The title and head comment of `closings.test.ts` name the source, not `dist`. |
| 730, second half | `build.test.ts`, after its own build: `node dist/safety/erase/main.js` with a wrong word prints the usage and exits 1. No new build, no second run beside it. |
| F-T-052-731 | A test in which only the query for the list of due chats fails, and `erase_failed` is said. Red with the fault `listFailureSilent` (`f6e-o/faults.mjs`). |
| F-T-052-732 | README, `erase_failed`: one more half sentence: or the line, the question for late chats or the list could not be read; if it stays, look at the database. |

Proof: `f6e-o/clean.mjs` shows how a clean copy is made (`git archive`, linked `node_modules`, no `dist/`). Show red before and green
after on such a copy, inside your own folder under `data/f6f/`. Faults one by one, file cache off, proven loaded: `listFailureSilent`; the
built command that exits 0 at a wrong word; the usage left out.
Own database `yaarian_f6f_test`, dropped by its full name. Run only `src/safety/erase`, `src/build.test.ts`, typecheck, lint.

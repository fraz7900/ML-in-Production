# The shared bio rules, last small delta (contract T-055, `52d340eb..4967cfd0` of `agent/T-055-0-contract`)

For a fresh Opus (O) and a fresh Astra (S). You wrote none of it; the orchestrator did. About 60 lines: keep it short, aim at half an hour. Main checkout `/home/fraz79/projects/paseo-trial-repo`, read only. **Read** `docs/review-protocol.md` (a DELTA review), D-544 (43) and D-549 in `ship/decisions.md`, `data/reviews/t055-0-astra-r2.json` and `t055-0-opus-r5.json`. Reproductions: `T-055/contract-r5-astra/`, `contract-r5-opus/`; my runs: `contract-r6-author/`. CRITICAL: `packages/shared/**`.
This is the last narrow repair of this contract (D-269): a BLOCKER or MAJOR that you find goes to the user as a question.

| Point | What was done |
|---|---|
| F-T-055-246 (MAJOR) | `m.me` like `t.me` in any letters; the endings of short-link services (`gle`, `gl`, `do`, `cc`, `im`) before a stroke in any letters |
| 247 (MAJOR) | the IPv6 check splits once and looks from both ends, no repeated pattern; a time test, and more pieces in the long one |
| 248 | a round number without signs has at most nine digits; none begins with 0 |
| 261 | whole thousands with commas do not count ("Rs 10,000, 20,000, 50,000"); "1 500 000", "1,00,00,000" |
| 262 | tests for round hours, verses, lakhs, sessions, dates, addresses, each with the text of the review |
| 263, 264 | the head of `bio.ts` says how large the holes are |
| 96, 99, 234 | open as MINOR, by intent: "AI.ML/data", handles with a space, rare signs between digits, lists of small numbers |

**Look at**
1. 246 and 247 first; every other pattern of the file for time (exponential or worse), with your own texts built from pieces.
2. What passes now and was refused at `52d340eb` (whole thousands, round numbers): can somebody write a real number of ten digits or more with it? What is refused now and passed (link endings before a stroke: honest texts like "chai.Do/karo"?).
3. Three colons in a row ("10:30:::") count as an address now. Harmless?
4. Planted faults in the new lines, each proven loaded, vitest's file cache off (`fsModuleCache: false`). I planted none.
5. Is the head of `bio.ts` true, sentence by sentence?

**Rules:** your folder is in my message; `git switch --detach 4967cfd0`, `npm run build:shared` in `projects/yaarian`. Tests of `packages/shared`, typecheck, lint of `packages/shared/src`; no database, no container, no full run. Short plain commands: no heredoc, no `sed`, no variable in a redirect (also not `$OLDPWD`), no `rm`/`mv`, no `git checkout` of files, never `npx`; scripts with the Write tool; a dcg block is reported and not walked around. No fetch, install, push or pull request; no tracked file stays changed. Scratch, with every cache, in `data/contract-r6-<who>/`, left until I have copied it. The repository is public.
Result: `data/t055-0-opus-r6.json` / `data/t055-0-astra-r3.json`, form as in `data/reviews/`, `line` one number, status `open`, `fixed`, `regressed`, `decision` null; 153 stays open as a whole. New ids O: F-T-055-276 to 285, S: F-T-055-249 to 260. No read-back; finish with one verdict, each old point and each new finding in one line, and what you did not verify.

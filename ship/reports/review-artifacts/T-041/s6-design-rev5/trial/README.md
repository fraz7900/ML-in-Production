# Trial for T-041 S6, revision 5

Results: `races-output.txt` (every scenario of findings 1281, 1282, 1283 and 1288, and the waiting), `mix-rev5-output.txt` (300 mixed rounds), `mix-rev4-output.txt` (60 rounds of the old order: the limits break).

| File | What |
|---|---|
| `requests.ts` | The prototype: create in the orders `rev4`, `keys` (talk keys alone), `rev5`, `unordered` (a mutant); accept, "not now", cancel, sweep |
| `prototype/` | `031_talk_asking.sql` and `end.ts` (block, closing, sweep), as they stood in the copy of the server |
| `patch-copy.mjs` | The talk key in `db.ts`, the closing, the block, in the copy only |
| `world.ts`, `races.ts`, `mix.ts`, `scan.ts`, `leftover.mjs` | Schema and people; the scenarios; the mixed rounds; the scan of `lock-sites.ts` over the copy; schemas of this trial that were left over |

To run it again, from `data/s6-design-rev5` (it needs the local test database):
1. Unpack `packages/shared`, `services/backend` and `tsconfig.base.json` of `f96cd1d4` (all under `projects/yaarian`) with `git archive` into `server-copy/`, and build `packages/shared` with `tsc`.
2. Put `prototype/031_talk_asking.sql` into `server-copy/services/backend/migrations/` and `prototype/end.ts` into `server-copy/services/backend/src/talk/`.
3. `node trial/patch-copy.mjs`, then `node trial/link-packages.mjs`.
4. `DEPLOY_ENV=test ../../projects/yaarian/node_modules/.bin/tsx trial/races.ts`, the same with `trial/mix.ts rev5 300`, one after the other: each uses up to 8 connections.

Each run has its own schema, prints its name and drops it at the end. After a killed run: `node trial/leftover.mjs <name>`.

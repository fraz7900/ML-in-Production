# Review of T-056 X1: a body limit that fits what the app sends (round 1, full)

You are a fresh reviewer; you did not write this. A small slice, not on a critical path, but `app.ts` serves every route: one Opus and one
Astra review at the same head.

- **Head: `0f32ac3d021b49d272e772fb431dfeca245d2bf5`**, branch `agent/T-056-x1-body-limit`. Base: `27f2f4440073a7f1bb05e019b8bc930d3cbaa705`.
- Two commits: `7d7516cb` (red tests), `0f32ac3d` (change). 115 added lines, three files.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md`
Part D, `docs/review-protocol.md`; `ship/reports/review-artifacts/T-056/x1-brief.md` (the task: the criteria are "Goal", "Do" and
"Tests") and `x1-build/pr.md` (what the builder says; check it).

**Look hardest at**
1. **Can a request of the real app be larger than 16 KiB?** Go through every request in `apps/mobile/src/api` and every request schema
   yourself, with the longest text in every form the app can send (JSON escapes, letters outside the basic plane, spaces that are only
   cut off by the server, lists with doubles). Also older apps that are still let in. A refused message or report would be the real harm.
2. **What does the person see at a 413?** The app's handling of the code (`apps/mobile/src/api/errors.ts`): no endless retry, no lost text.
3. **Is it really refused early?** 413 before the body is read to its end, before the sign-in, the rate limit and the database, with a
   length and chunked. What happens to the connection afterwards, and can the log line hold anything of the body?
4. **Every route:** also those that are registered with an option of their own, in a plugin, or later by a hook; the websocket upgrade; the
   LiveKit webhook keeps 64 KiB.
5. **Order with the version check, content types and empty bodies:** no reply changes for a request under the limit.
6. **The tests:** red on the base for the right reason; would they turn red when a text limit in `@yaarian/shared` grows?

**Faults:** plant at least two of your own, one at a time, with a proof that each was loaded (`--no-fsModuleCache`).

**Checks:** `src/app*.test.ts`, `src/webhook*.test.ts`, every test that names `bodyLimit`, 413 or `REQUEST_TIMEOUT_MS`,
`src/lock-sites*.test.ts`, typecheck, lint. The orchestrator runs the whole server suite. At most 2 workers.

**Findings, rules of work, read-back and form of the report:** as in `../T-052/e6-s1-review-brief.md`, from "**Findings:**" to the end, with
the ids **F-T-056-90** and following (Opus) and **F-T-056-110** and following (Astra). First the read-back in five lines, then stop and wait
for my go.

# Review of T-056 A1: the shapes for small files in the contract (round 1)

You are a fresh reviewer; you did not write this. CRITICAL slice (`packages/shared/**`), written by the orchestrator, so read it as you would
read anybody's: one Opus and one Astra at the same head.

- **Head** `b87021e422a2a1777498963d73a2a89fee60dc4e`, branch `agent/T-056-a1-file-contract`; **base** `27f2f4440073a7f1bb05e019b8bc930d3cbaa705`
  (main). `git diff <base> <head>`: 4 files, 88 lines added, 6 taken out.
  Round 1 (Opus, PASS) was at `cda2c02115d9050ca69e2967e2373357bd0992cf`; the commit after it repairs its five MINOR (F-T-056-130 to 134,
  `a1-r1-opus/result.json` beside this file).

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` Part D,
`docs/review-protocol.md`; `packages/shared/src/common.ts`; for the comment in `deletion.ts`: `ship/reports/review-artifacts/T-052/e6-design.md`
sections 5 to 7 and the table of what stays.

**What it is for.** A later feature lets a person send small files (profile photo, chat picture, voice). None of them is built; decision D-592
allows only the shared ground, switched off. This slice gives that ground its words: the id of a file (`FileId`), the key that an app makes
so that a retry does not store a file twice (`UploadKey`), the header that carries it, and the largest size. Nothing uses them yet.

**Decided already:** the prefix `fil`; a key of exactly 22 characters without a prefix; the header's name; 409,600 bytes as the ceiling of all
kinds; no field in any payload yet. Do not reopen them unless something breaks.

**Look at**
1. Can a key pass as an id of any kind, or an id as a key? Can a form pass that a header cannot carry, or that a log or SQL would trip over?
2. Are the names and the comments true and enough for the two who will build on them (server and app)? Is a promise in a comment one that
   nothing keeps yet, and is that said?
3. Does an app that is installed today, or the server of today, change in any way? Look at what `index.ts` exports and who lists exports.
4. The comment on `eraseBy` in `deletion.ts`: is every sentence true to the design of the erasing (`T-052`), including what is not built
   yet? Is something that stays left out?
5. Do the tests hold every rule? At least three planted faults of your own, not these: start, end, longer, shorter, plain base64, line
   mode, other prefix, capitals in the header, size.

**Checks:** the whole `packages/shared` suite, typecheck, lint; `grep` for other users. No database, no full server suite.

**Rules of work:** short plain commands; no heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files,
never `npx`; planted faults only in your own folder and taken back, `git status` clean at the end; vitest with `--no-fsModuleCache`; scratch
only in the folder of my message, left until I write that my copy is made. dcg or a permission rule blocks something: stop that step, report
code and command, no other way. Codex: asking for escalated permission is the normal way out of your own sandbox; ask with whole scripts. No
fetch, install, container, push, agents, `shipctl`. Untracked files that you find are not yours.

**Findings:** ids as my message says, class and cause tag, severity by the rubric (MAJOR needs a broken acceptance point or documented
behaviour AND a saved reproduction). Result as JSON (form as `data/reviews/t048-smallb2-opus.json` in the main checkout, `decision` null) in
your scratch.

**First** a read-back in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know), then stop and
wait for my go.
**Finish with:** PASS or FAIL, the findings in one line each, your answers to 1 to 5, the faults, the commands with results, what you did not
verify.

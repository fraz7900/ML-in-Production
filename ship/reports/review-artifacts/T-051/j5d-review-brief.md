# Small delta review: the last test repairs of pull request #212

You are a fresh reviewer and wrote none of this. Read first `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, Part D of
`docs/lessons.md`. Then answer in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know) and
stop. The orchestrator says go, and names the exact head.

## What it is

Branch `agent/T-051-j5c-all`, pull request #212, the first outside test. Everything up to `b7ad045f8461a63cf2d5a1bc76cc241a73854a31` has an
Opus and an Astra PASS for all six tasks. GitHub's `yaarian` check then went red. Since then only test files changed:

1. `projects/yaarian/scripts/phone-test-gaps.test.ts` (`7b086685`, brief `T-051/j5d-brief.md`): the clean-up replaced `process.env` by a plain
   object; the newer Node on GitHub (24.24.0, here 24.21.0) gives a child process without `env` the real environment.
2. `projects/yaarian/scripts/e2e-consent-call.ts` and `projects/yaarian/apps/mobile/e2e/practice.e2e.ts` (brief `T-051/j5d2-brief.md`): two
   end-to-end scripts that were behind the reviewed product.

Base of your review: `b7ad045f8461a63cf2d5a1bc76cc241a73854a31`. Head: named with the go. All briefs and evidence:
`/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051/` (`j5d/native-env.cjs` is the stand-in for the newer Node).

## Questions

1. Does the diff touch only test files, and nothing that a phone or the server runs?
2. Is any older expectation weaker than before? In particular: does the practice test still prove that the request is cancelled by the
   sign-out and not by something else; does the consent script still read strictly?
3. Does the new clean-up restore everything (added, changed and deleted keys), also when a case fails half-way? Does the 900 ms check hold on a
   slow machine, and can it go red for a wrong reason on a fast one?
4. Is there another test on this branch with the same trap (replaces `process.env`, then starts a child without `env`)?
5. Is the product right in both e2e cases, or did a script get bent around a real fault? Read `FriendRequestAnswer` in
   `packages/shared/src/friends.ts` and `live` in `apps/mobile/src/api/client.ts` and `src/sync/sessionScope.ts`.

## Run (from `projects/yaarian` in your own worktree, literal log paths, independent commands at the same time)

- `phone-test-gaps` plain and with the stand-in; the old clean-up with the stand-in must be red.
- The two changed e2e scripts (compose containers are running; never start, stop or change them; the scripts make and drop their own
  databases).
- One planted fault of your own for each file, taken out again with Edit.
- The full server and app suites were run by the orchestrator at `b7ad045f` and are run by GitHub at the head: you need not repeat them.

## Limits and result

Only your own worktree, scratch in `data/j5d-o/` (Opus) or `data/j5d-s/` (Astra), reproductions there too. No `npx`, `sed -i`, heredoc, `rm`,
`mv`, `git checkout` of files, installs, containers, commits or pushes. A dcg block: stop and report code and command. For Codex: asking for
escalated permission is the normal way out of your own sandbox.

Write `findings.json` in your scratch in the format of `docs/review-protocol.md`: ids `F-T-051-630` to `639` (Opus) or `640` to `649` (Astra),
severity, class, cause tag, reproduction, `decision` null. Then one verdict (PASS or FAIL) that holds for T-048, T-051, T-052, T-053, T-054 and
T-055 at the head, with one line each if a task is not touched by this diff, a table of what you ran, and what you did not run.
Leave the scratch until the orchestrator has copied it.

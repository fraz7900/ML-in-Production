# Small review: srv5, a faster lock scan and four repairs in one test file (T-051)

You are a fresh reviewer and wrote none of this. Read first `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, Part D of
`docs/lessons.md`. Then answer in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know) and
stop. The orchestrator says go.

- Branch `agent/T-051-srv5-scan`. Base `a047413ee6df01e18464124d84fb4ae6797edd95` (pull request #213, Opus PASS and Astra PASS there).
  Head `69288bf9b08b52171e3814ee2a37273ca238247b`: two commits, 2 files, +104 -67. No server behaviour, no package.
  - `15171fc4`: `services/backend/src/lock-sites.ts`, the scan that every `lock-sites*.test.ts` uses to find a wrong lock order in the
    production files. Three pure functions remember their result by the text. Why: on GitHub's slow machine two scan tests passed 15 s.
  - `69288bf9`: `services/backend/src/j5a-together.test.ts`, repairs of F-T-051-655, 660, 661 and 662 (MINOR, all test only).
- Task: `T-051/srv5-brief.md`. Builder's tables and scripts: `T-051/srv5-build/` (`pr-body.md` first). The findings: `T-051/srv4c-o/` and
  `T-051/srv4b-s/`. All under `/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/`.

## Questions

1. **Can the faster scan miss a fault that the old one found, or answer differently?** Think of: two different `prepare` functions sharing one
   memory; a function that is not pure (state of a regular expression with the `g` flag, a counter, the position in a file); a result that a
   caller changes; an order of calls that matters. Compare old and new yourself on inputs of your own, not only on the builder's.
2. Does a planted wrong lock order in a production file still turn the scan red, also when the same file is scanned twice, once right and once
   wrong, in one process?
3. Are 655, 660, 661 and 662 closed? One line each, with your own proof. Do the older faults 591, 601, 602 and 610 still turn their case red?
4. `onTestFinished` runs newest first: is there an order of failure in which a case leaves a pool, a proxy, a database, fake timers or a mock
   to the next case? Can the repaired file stay green although a clean-up failed?
5. The new limits (11 s for a wait, 3 s for a close, 15 s for a case): can they turn a right run red on a slow machine with few cores?

## Run (from `projects/yaarian` in your own worktree, one worker, module cache off)

`j5a-together.test.ts` (also under load of a few busy processes of your own, which you end again), `lock-sites.test.ts`,
`lock-sites.talk.test.ts`, `lock-sites.aliases.test.ts` and at least three more of the `lock-sites*.test.ts` files. At least four planted faults
of your own, one by one, proven loaded, taken out again. Typecheck and lint. The orchestrator runs the whole server suite and the five
end-to-end scripts: do not repeat them. Own database: `yaarian_srv5o_test` (Opus) or `yaarian_srv5s_test` (Astra), dropped by its full name.

## Limits and result

Only your own worktree; scratch in `data/srv5-o/` or `data/srv5-s/`, reproductions there. An untracked file that you find there is not yours:
leave it. No `npx`, `sed -i`, heredoc, `rm`, `mv`, `git checkout` of files, installs, containers, commits or pushes; end only processes of your
own. Make the scratch folder in a command of its own before the first log goes there. A dcg block: stop and report code and command. For Codex:
asking for escalated permission is the normal way out of your own sandbox.

`findings.json` in your scratch in the format of `docs/review-protocol.md`: ids `F-T-051-680` to `684` (Opus) or `685` to `689` (Astra),
severity, class, cause tag, reproduction, `decision` null. Then the verdict for T-051 at the head (PASS or FAIL), a table of what you ran, and
what you did not run. Leave the scratch until the orchestrator has copied it.

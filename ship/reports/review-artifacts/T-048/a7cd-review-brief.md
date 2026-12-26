# Review: the app's lines joined, and the last repairs (T-052 A7c, T-048 A7d), fresh Opus

Yaarian is a friends-first calling app; the first outside test has friends and chat, no calls. A7c joined two lines of app repairs and settled small points. A7d is the narrow last pass over what the second reviewer (Astra) still failed, and repairs a crash that blanked the app. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`; D-522 to D-530 in `ship/decisions.md`; the briefs `ship/reports/review-artifacts/T-052/a7c-brief.md`, `T-048/a7d-brief.md`; the builder's texts `T-052/pr-t052-a7c-body.md`, `T-048/pr-t048-a7d-body.md` (claims to be checked); the results `data/reviews/t048-a6a1-astra-r2.json`, `t048-a6a2-astra-r2.json`, `t051-a7-astra-r2.json` (all FAIL), `t052-a7b1-opus-r1.json` (FAIL, the crash 286), `t052-a7b2-opus-r1.json`; `docs/client-sync.md` in `projects/yaarian`.
**Harness with the real React:** `T-048/astra-a6d/` and `T-052/a7b-opus-r1/` (READMEs there). Use it for everything that is drawn: the app's own tests use a stand-in that forgives mistakes.
**Your folder** is in my message: `git switch --detach ff150c47`, `npm run build:shared` in `projects/yaarian`.

| Slice | Diff | Old ids | New ids | Result file |
|---|---|---|---|---|
| T-052 A7c | b8a857b1..eea56886 (with the merge of 70df9162) | F-T-052-252, 286 (repaired only in A7d), 301; F-T-048-466, 471, 476 to 478; F-T-051-296, 297 | F-T-052-321 to 335 | `data/t052-a7c-opus-r1.json` |
| T-048 A7d | eea56886..ff150c47 | F-T-048-486, 487, 491 to 493; F-T-051-359, 360, 385; F-T-052-252, 286 | F-T-048-506 to 525 | `data/t048-a7d-opus-r1.json` |

A7c does not go anywhere without A7d. Judge A7c by what it does itself, and say of 286 "repaired in A7d" if it is. A7d has 514 added lines, most of them tests; its size is accepted.

**Look hardest at**
1. **The crash (286):** no screen of the whole app fails when it is drawn, changed, drawn again and taken away, in the development and the production build; every effect in `src/` returns nothing or a function.
2. **The joining:** each promise of A7b1 and of A7b2 holds in the joined app: a chat that closes itself beneath a cover, a call, the suspended screen, the delete screen; the re-reads with the elapsed guards; nothing is said beneath a cover and what was silent is said once.
3. **The one rule for the check:** random orders of refused and good connections, renewals (slow, lost, refused), sleep, returns, suspension and lift in between, answers late. A suspended person learns it within the promised time; nobody active is shut out by an old answer; never two askings at once; no storm (count for an hour); the rule really replaced the old one: is anything of it left that can work against the new one?
4. **After sign-out, suspension and deletion:** nothing goes out and nothing old comes in, whatever is late: answers, frames, timers, retries. The new small state "deletion unknown and the key dead": is it safe, can the person get out of it?
5. **Words with their status:** the table against the server's real pairs and the contract; every unlisted pair gives the general sentence; is a useful advice lost that a person needs?
6. **477:** the registration that was given up: broken off, late, answered twice; an invitation code is never lost by it, no account is left that nobody knows of.
7. **The report's words:** kept when the person goes; reach the right person; gone when sent or deleted.
8. Older tests that were changed on purpose: is anything of value lost? Faults of your own, an own cache folder for each, each proven loaded.

**Checks:** the touched tests and their neighbours, typecheck, lint. No full app run (clean: 3667). At most 4 workers, one run at a time.
**Commands and the way to finish** as in `T-052/e9c-review-brief.md`: short plain ones, no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, never `npx`; long runs as background commands whose log you read when they end; a dcg block is reported and not walked around. Scratch only in `data/t048-a7cd-opus-r1/` at the ROOT of your folder, without links; leave it until I write that my copy is made. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public.
A BLOCKER or MAJOR needs a saved reproduction. `decision` null; status `open`, `fixed`, `deferred`, `regressed`. Points of another task than the file's go into its summary. No read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers, what you did not verify.

# T-048 (keeping one's account): fresh review of the design, before anything is built

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- Object: `ship/reports/review-artifacts/T-048/design.md` in the main checkout `/home/fraz79/projects/paseo-trial-repo` (180 lines). Its brief: `s0-design-brief.md` beside it; the note before it: `ship/reports/review-artifacts/T-033/account-loss.md`.
- Decided by the user and not open (D-349): a sign-in lasts one year after its last use; a phone without a valid sign-in may make a new account, blocks and bans carry over, the old account stays closed; recovery comes together with email sign-in; email stays optional.
- Accepted by the orchestrator: the old account's OWN blocks and its practice-call restrictions carry over too; at most three used accounts for each phone in 30 days; a closed account is deleted 30 days after closing (built by the deletion task).
- Read (tracked files with `git show origin/main:<path>`): `PROJECT.md`, `docs/project-map.md`, `docs/threat-model.md`, `docs/lessons.md`; D-114, D-252, D-267, D-269, D-339, D-341, D-342, D-345, D-348, D-349 in `ship/decisions.md`; the code that the design names. The app at `0b0bbcef` and `9449668d`; migrations 026 to 028 at `b006ea5a`.

## Look for mistakes, above all these
1. **An account closed although its owner still wanted it.** Every way in which a registration can happen without that intention: a second screen, a retry after a lost reply, a restored phone backup, an install id that two phones share (a cloned phone, a moved app), a tester's emulator, an old app version, a stranger.
2. **The transaction (3.3) and its locks:** the replacement key, the exclusive account key, the order against renewal, sign-out, delivery, block, message, call, sweep, clean-up. Try the main races on the project's Postgres in a schema of your own, if it is cheap.
3. **Blocks (4):** a way for a blocked person to reach the other one again, or for anybody to learn of a block or that two accounts are one person: copy, late block, friends and pending requests, the time, discovery, the handle, the 409, the 429, the 403.
4. **The hash (3.2):** is an unsalted SHA-256 of a random UUID enough here? The old server beside the new tables; the rollback; the backfill; the locks of `ALTER TABLE accounts`.
5. **The year (2):** what gets worse, and is it said plainly enough? Tokens stolen from a backup, a sold phone, a suspended person.
6. **The words (5):** true, short, and understandable for somebody who does not know what a sign-in is? Does a text give away something that it must not (a ban, a block)?
7. **What Apple and Google demand** about deleting an account: does closing without deleting break it for the first testers?
8. **The slices:** order, size, what is missing, which test would not find its danger.

## Rules
- Severity as in `docs/review-protocol.md`, applied to a design: BLOCKER and MAJOR need a named rule or a named harm to a person AND a sequence of steps that leads to it. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs F-T-048-1 to F-T-048-30. For each finding the sentence or the lines that would settle it.
- Design review only: no code, no change to a tracked file, no commit, push, fetch or install. Write only into this folder's git-ignored `data/`. Leave everything else there alone. Commands as in D-331 (no heredoc, no variable in a redirect, no `rm`). Nothing about this project goes to an outside service.
- Result: `data/t048-design-opus-r1.json` (`{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`) and a short message: may S1 and S2 start, may S3 to S5 start, the findings, what you did not verify.

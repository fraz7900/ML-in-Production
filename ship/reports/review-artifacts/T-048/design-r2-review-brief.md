# T-048 (keeping one's account): second fresh check of the design, revision 2, before S3a to S6 are built

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- Object: `ship/reports/review-artifacts/T-048/design.md` in the main checkout `/home/fraz79/projects/paseo-trial-repo` (revision 2, 190 lines). First check (fresh Opus, FAIL: 5 MAJOR, 11 MINOR): `data/reviews/t048-design-opus-r1.json`, SQL and races in `ship/reports/review-artifacts/T-048/design-opus-r1/`.
- Decided by the user (D-349) and accepted (D-350, D-353), not open: one year after the last use; a new account on the same phone with blocks and bans carried over and the old one closed; recovery together with email; email optional; three used accounts for each phone in 30 days; deletion of closed accounts after 30 days.
- S1+S2 are built and in review (`git show 47455062`, migration 029); they are not your object, but S3a to S6 stand on them.
- Read (tracked files with `git show origin/main:<path>`): `PROJECT.md`, `docs/project-map.md`, `docs/threat-model.md`, `docs/review-protocol.md`; D-114, D-267, D-269, D-342, D-345, D-348, D-351, D-352 in `ship/decisions.md`; the code that the design names; migrations 026 to 028 at `b006ea5a`; the app at `9449668d`.

## Judge
1. **Are the 16 findings really settled by the text?** Above all F-1 (a late registration closes the account in use) and F-4 (a late block shows the new account).
2. **The question (3.1, 3.2, 3.4):** 409 with a value that names the account, the repeated request with the value. Lost replies at each step; two phones with one install id; a value of an account that was closed meanwhile; an old app; what "used" means at its edges (a request received but not answered, a block, a report about the person); can the value be guessed, reused, or tell a stranger anything? What does the keyed hash need (which secret, what if it changes)?
3. **The one-direction block (4.2) and held requests:** go through everything that X can do or see, step by step, with and without the late block, also with a second account or phone, over time (14 days, cancel, repeat, rate limits, counters, push), and with T-041's requests and calls. The same for S. Is "S never answers" really the only trace?
4. **Hidden without a valid sign-in (5):** who else loses what (requests in progress, chats, reports, staff, counts)? Can somebody learn from it when a person signed out, or tell it from a block?
5. **The words (6):** true and understandable for somebody who never had a password; nothing gives away a ban or a block.
6. **The slices:** order, size, tests that would not find their danger, and what the brief of S3a must say so that a builder does not guess.
7. **Section 7:** are the two questions to the user fair and complete?

## Rules
- Severity as in `docs/review-protocol.md`, applied to a design: BLOCKER and MAJOR need a named rule or a named harm to a person AND a sequence of steps that leads to it. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs F-T-048-91 to F-T-048-120. For each finding the sentence that would settle it.
- Design review only: no code, no change to a tracked file, no commit, push, fetch or install. SQL and races only in a schema of your own on the project's Postgres, which you drop. Write only into this folder's git-ignored `data/`; its branch belongs to another task. Commands as in D-331 (no heredoc, no variable in a redirect, no `rm`). Nothing about this project goes to an outside service.
- Result: `data/t048-design-opus-r2.json` (`{"summary","findings":[…]}` as in the first check) and a short message: may S3a, S3b, S4, S6, S5a, S5b start; the findings; what you did not verify.

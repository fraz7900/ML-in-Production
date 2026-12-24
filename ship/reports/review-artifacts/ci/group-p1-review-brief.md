# Group P1: were the slices joined rightly? (D-421, D-424, D-452, D-453)

Yaarian is a friends-first calling app. Thirteen finished slices go to `main` together, once, by a decision of the user (D-421): **each slice has already passed two fresh reviews at exactly its head.** You do NOT review the slices again. You look only at the joining. Nothing is merged yet; the user decides that.

- **Head `8f278eb6`** (`agent/group-p1`), checked out in your folder without a branch; packages installed. Base: `origin/main` `50b8f35e`.
- **Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only), folder `ship/reports/review-artifacts/ci/`: `group-p1-brief.md` (what was asked, with the list of heads), `pr-group-p1-body.md` (the text for the pull request), `restack-rehearsal.md` (the rehearsal; conflict C1; "Silent contradictions"). D-421, D-424, D-452, D-453 in `ship/decisions.md`. The review records: `ship/reviews/T-041.*.json`, `T-047.*.json`.

## Judge
1. **Is exactly what was reviewed in it?** Each of the 13 heads is a parent of a merge, in the named order, and nothing else is there: `git log --first-parent`, and for each merge the difference between what Git makes by itself and what was committed (`git show --remerge-diff <merge>`). Only C1 may show anything. For each head: two records PASS (an Opus and an Astra) at exactly that commit; S4d `19377682` has one FAIL that the user has settled (D-431).
2. **C1** (`services/backend/src/logging.ts`): the union of both sides, nothing lost, nothing twice.
3. **What Git does not see:** places where two slices are each right and wrong together: the order of the hooks in `app.ts`, who uses the maintenance pool, log codes, migrations 026 to 028 in order and on a database that already has 025, the contract in `packages/shared`, texts and comments that another slice has made untrue. Look for new ones, not only the listed ones.
4. **The text of the pull request:** is every sentence true for a person who decides by it, above all "What this brings for users" and "How to go back"? If it is cheap: apply the migrations 026 to 028 to a database at 025 with a few friend calls in it, and start the server of `50b8f35e` against the result (a schema of your own on the local test database).
5. Two or three test files that touch several slices at once; no full suites (they ran: backend 1791, mobile 1611, end-to-end 23 checks, all green).

## Rules
- Findings only about the joining; what lies inside one slice is "out-of-diff" and goes to the backlog. Severity as in `docs/review-protocol.md`; BLOCKER and MAJOR need a reproduction. "status": open, fixed, not-fixed, regressed; "decision" stays null.
- Single files, one worker, `--fsModuleCache=false` if you change code in a copy. Scratch only in `data/<name>` at the root of your folder, nothing in `/tmp`; the files of others in `data/` stay unread. No commit, push, fetch or install; start, stop or change no container. The user may be testing with two phones on this computer (folder `t-039-201-review-opus`): never touch it.
- Commands: files with your write tool; short plain commands; no heredoc, no variable in a redirect, no `rm` or `mv`; a blocked command is reported with its code; nobody uses `dcg allow-once`. Nobody pushes to `main`, force-pushes or deletes it.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings by ID, what you ran, what you did not verify, and whether you would let the user merge this once GitHub's checks are green.

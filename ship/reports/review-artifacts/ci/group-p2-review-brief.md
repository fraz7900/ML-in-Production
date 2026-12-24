# Group P2: were the slices joined rightly? (D-421)

Yaarian is a friends-first calling app. Finished slices go to `main` in four groups, by a decision of the user: **each slice has already passed two fresh reviews at exactly its head.** You do NOT review the slices again. You look only at the joining. Nothing is merged yet; the user decides that.

- **Object: `agent/group-p2` on top of `agent/group-p1` `8f278eb6`** (P1 has its own two joining reviews, PASS). The head is in your prompt, checked out in your folder; packages installed.
- **Slices, in this order:** T-041 S5a `dfe0e94d`, S5b `c0be3fae`, S5c1 `9750a987`, S5d `28ba52a5`, S5c2 `ffc40030`; then one small commit that solves a clash between S5c1 and S5c2 in a test.
- **Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only), folder `ship/reports/review-artifacts/ci/`: `group-p2-brief.md` (what was asked), `pr-group-p2-body.md` (the text for the pull request), `restack-rehearsal.md` (conflicts C2, C3; "Silent contradictions"); D-421, D-453 in `ship/decisions.md`; the review records `ship/reviews/T-041.*.json`.

## Judge
1. **Is exactly what was reviewed in it?** Each of the 5 heads is a parent of a merge, in this order, and nothing else is there. For each merge the difference between what Git makes by itself and what was committed (`git log --first-parent --merges --remerge-diff -p 8f278eb6..<head>`): only C2, C3 and the README paragraph of S5c2 may show anything. For each head two records PASS (an Opus and an Astra) at exactly that commit.
2. **C2, C3 and the README paragraph:** both sides' behaviour kept, nothing twice, every sentence true for the joined server (a block does not wait for the repair of a room, but can wait behind another request, about 6 s and rarely up to about 10 s).
3. **The clash in `calls-end-races.test.ts`:** is the new form right, does the case still prove something, and does another test in another slice expect the old behaviour?
4. **What Git does not see:** places where two slices are each right and wrong together: the order of locks (block, loop, token, join check, clean-up), who uses which pool, the clean-up's 4 seconds beside S5c1's loop with page after page, log codes, `S5B_MERGED`, `e2e-consent-call.ts`, the contract in `packages/shared`, comments that another slice has made untrue. Look for new ones.
5. **The text of the pull request:** is every sentence true for a person who decides by it, above all "What this brings for users" and "How to go back"?
6. Two or three test files that touch several slices at once; no full suites (they ran).

## Rules
As in `group-p1-review-brief.md` (its section "Rules" holds for you, word by word). Result as JSON at the path in your prompt. Finish with a short message: verdict, findings by ID, what you ran, what you did not verify, and whether you would let the user merge this once P1 is on `main` and GitHub's checks are green.

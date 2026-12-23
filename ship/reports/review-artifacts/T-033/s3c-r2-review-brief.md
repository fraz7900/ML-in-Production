# T-033 S3c (one owner of the sign-in for the whole running app): second quality review at 0b0bbcef

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

This is an ordinary code review of our own mobile app before a merge. The question is reliability: when the app's screen is taken down and built again, or two screens exist for a moment, do registration, sign-out, renewal and "Try again" do the right thing, once?

- Head `0b0bbcef`, checked out; packages installed, shared code built. Object: **the new part `5c169262..0b0bbcef` in full**, and the slice as a whole `9ff34574..0b0bbcef`. 9ff34574 is S3b (both final reviews passed). No pull request yet (GitHub checks are stopped for a billing reason; not a finding).
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`): `docs/review-protocol.md`; D-338, D-339, D-341, D-342 in `ship/decisions.md`; in `ship/reports/review-artifacts/T-033/`: `s3c-brief.md`, `s3c-fix1-brief.md`, the text `pr-t033-s3c-body.md`; the first round `data/reviews/t033-s3c-astra-r1.json` (FAIL: 481, 482 MAJOR; 483 to 485) and `data/reviews/t033-s3c-opus-r1.json` (PASS: 461, 462), tests in `s3c-astra-r1/` and `s3c-opus-r1/`.

## The table that the controller now enforces
| Action | loading | storageError | signedOut | registering | signingOut | erase failed | signedIn |
|---|---|---|---|---|---|---|---|
| register | no | no | yes | no | no | no | no |
| signOut | yes | yes | no | no | no | no | yes |
| "Sign in again" | yes | yes | no | no | no | no | no |
| "Try again" | no | yes | no | no | no | no | no |
| retry the erase | no | no | no | no | no | yes | no |
| a later screen appears | no | reads again | no | no | no | no | renewal if due |
| back to the foreground | no | no | no | no | no | no | renewal if due |

## Judge
1. **Is the table right, and does the code follow it?** Each "no" and "yes": can it leave a person stuck (a button without effect and no way on), lose a sign-in that cannot be recovered, or bring an old one back? In particular: "Sign in again" while a read is running (the author's open point 3), and sign-out while registering is "no".
2. **481, 482, 461, 483, 484, 485, 462:** closed? In every order of two screens and slow or failing storage?
3. **The older tests that were changed:** three now expect that a registration during a running read does nothing (`pr200-r3-d294`: 284 twice, 261 G2); others load first or sign out first. Is each reason right, and is anything from #200 or S3b no longer protected?
4. Anything new broken by this pass? Is the text of the pull request true?

Known and accepted: a live call without a screen (condition in `docs/call-lifecycle.md`); 446; every other request ends the session on any 401 (own slice later); nothing was tried on a phone.

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; changed copies only in this folder's git-ignored `data/`. At most 2 workers, about a minute per run.
- Commands as in D-331: new scratch files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no `rm`. If a plain command is blocked, that step ends and goes under "not verified"; report the code.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave the data of earlier reviewers alone; do not look at the other reviewer's results. No private data to any outside service.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.

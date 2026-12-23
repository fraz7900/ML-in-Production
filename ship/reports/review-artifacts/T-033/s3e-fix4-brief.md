# T-033 S3e, one last line (the user's answer to D-370: a)

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

The author of this slice has hit the limit of their account, so you take over one very small correction. Branch `agent/T-033-s3e-failed-safety-notice`, checked out in your folder at `4ab81c1e`, packages installed; new commits only. Paths are under `projects/yaarian/apps/mobile`.

## What it is for
When a report about a person fails, the app keeps saying so until the person has seen it. Since the last pass, a new report about the same person takes the place of an older failed one. That goes too far: **a report about another message, or about another call, is another report.** Today somebody who reports two messages of the same person, of which the first fails and the second works, is never told that the first may not have arrived, and staff never see that message (F-T-033-661). This came from my own brief.

## Build, and nothing else
1. **Test first** (`__tests__/t033-s3e-safety-notice.test.ts`, in the style of the 642 tests there), red at `4ab81c1e`:
   - two messages of the same person: the first report fails, the second works; after going back the box still says that the first may not have been sent; "Try again" sends the first one, with its own message and reason;
   - both fail: "Try again" sends both;
   - the same for two calls (`callId`), as far as the existing helpers allow;
   - the control: the same message with another reason still takes the place of the older one (642).
2. **The repair,** one condition in `src/viewmodel/safetyOutbox.ts`, `started()`: replace only if `messageId` and `callId` are equal too. The reviewer has tried it: `ship/reports/review-artifacts/T-033/s3e-opus-r4/propose.cjs` in the main checkout `/home/fraz79/projects/paseo-trial-repo`; the finding is in `data/reviews/t033-s3e-opus-r4.json` (661).
3. The two comments in that file, `docs/client-sync.md` and the PR text `data/pr-t033-s3e-body.md` say "about the same message or call" instead of "about the same person". Add to the text, under "Known edges": 662 (after going back and opening the chat again, the box still doubts a report that was since sent with another reason) and 663 (the box can come back once after "Close" if the chat says the same failure). **No results of reviews in the text:** take out the column that names them, if there is one.

## Rules
- About 60 changed lines, most of them tests. No existing test changes; if one turns red, stop and tell me. No other idea goes in.
- Break the new condition once for the message and once for the call, and see a test turn red; undo it.
- Checks: the S3e test files while you work; at the end the whole mobile suite, typecheck and lint side by side (at most 4 workers altogether), `bash scripts/check.sh` in the root of your folder.
- Commands as in D-331: new files with your write tool, changes with your edit tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`. A blocked plain command ends that step and is reported as not verified; a blocked git command: report the code and WAIT. Nobody uses `dcg allow-once`.
- No `git fetch`, no install, no `sudo`, no write outside your folder and `/tmp`, no private data to outside services. No `.ai-handoff.md`, mem0, memory files or ledger. Other files in `data/` are not yours.
- Push once, when everything is green. No pull request. Nobody pushes to `main`, force-pushes or deletes a branch.

Finish with a short message: head, changed lines, which test was red with which breakage, results.

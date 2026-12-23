# T-033 S3f: two messages side by side, and three small gaps (app only)

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then at most eight lines how you do each point; then STOP until the orchestrator replies.

Branch `agent/T-033-s3f-two-lines` (from `ef354c3e`, the head of S3e), checked out in your folder, packages installed. Paths are under `projects/yaarian/apps/mobile`. About 200 lines with tests.

**Read** in the main checkout `/home/fraz79/projects/paseo-trial-repo`: the findings F-T-033-561 and 562 in `data/reviews/t033-s3d-astra-r1.json`; 601 and 602 in `data/reviews/t033-s3e-astra-r1.json`; 683 in `data/reviews/t033-s3e-opus-r5.json`; tests and tried repairs in `ship/reports/review-artifacts/T-033/s3d-astra-r1/`, `s3e-astra-r1/` (`trialReports.ts`, `trialPanel.tsx`, `reports.cjs`) and `s3e-opus-r5/`; the text of S3e `pr-t033-s3e-body.md`; `docs/client-sync.md` in the app folder; D-345, D-351, D-360, D-379, D-382, D-387 in `ship/decisions.md`.

## What it is for
When a block or a report about a person fails, the app must say so until the person has seen it. **Somebody who believes that they have blocked a person, and has not, is not safe.**

## Build (tests first)
1. **561:** on the chat, the profile and the call screen, the message about a block and the message about a report each have a line of their own (`src/ui/ReportPanel.tsx`), so that "Thanks, we received your report." never takes the place of "We don't know if this person is blocked. Please try again." The order: block first. Existing words stay. A screen reader is told of each one (look at how the panel does it today).
2. **601:** a late refusal of an older, equal report must not count as a success for a newer one. The reviewer's repair: a report that failed but was accepted meanwhile is ignored; it does not announce a success again. `block.applied` stays as it is.
3. **602:** "Try again" in the box sends exactly what the box holds, and does not drop a newer failure of the same message with another reason. Only a new report from the panel takes the place of an older one.
4. **683:** one test: a report without a message beside one with a message of the same person.
5. **562** (`src/api/client.ts`): registration and the first catalog load wait at most 10 seconds for the body of a 401, like every other request since S3d; afterwards they fail like a lost connection. No question to the server follows from it, because nobody is signed in there.

## Rules
- Not in this slice: 662, 663, 681, 682 (accepted for now, D-379), calls beyond point 1, new texts, `packages/shared/**`, the server.
- No existing test gets weaker; each changed one goes into the text with the old rule, the new rule and the reason. Break each point once on purpose and see its test turn red; undo it.
- Checks: single files while you work, at most 2 workers; at the end the whole mobile suite, typecheck and lint side by side (at most 4 workers altogether), `bash scripts/check.sh`. Two test files fail in some sandboxes with EPERM; that is not yours.
- Commands as in D-331: new files with your Write tool, changes with Edit, full paths written out, short plain commands; no heredoc, no `sed -i`, no variable in a redirect, no `rm` or `mv`. A blocked plain command ends that step and is reported as not verified; a blocked git command: report the code and WAIT. Nobody uses `dcg allow-once`.
- No `git fetch`, no install, no `sudo`, no write outside your folder and `/tmp`, no private data to outside services. No `.ai-handoff.md`, mem0, memory files or ledger. Other files in `data/` are not yours.
- Push once, when all is green. No pull request. Nobody pushes to `main`, force-pushes or deletes a branch. Text into `data/pr-t033-s3f-body.md`, without results of reviews.
- **Your account is at about 75% of its limit:** commit locally after each point. If you come close to the limit, tell me and stop; the work waits.

Finish with a short message: head, lines, which test was red with which breakage, results, open points.

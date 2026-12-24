# T-041 S7 P1: the app learns the words and requests of practice calls (nothing is shown)

Yaarian is a friends-first calling app. The server can let one person ask another for a practice call (switched off). The app knows nothing of it. This first slice teaches the app to send the requests and to understand the answers. No screen, no timer, no call.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `ship/reports/review-artifacts/T-041/t041-s7-screens-design.md`: sections 0, 2.1 rules 1 to 3, 3 ("Changed", "New"), **5 whole**, 6 row P1, 6.1 rows P1; D-478 and D-260 in `ship/decisions.md`; the contract `packages/shared/src/talk.ts` after the merge; `PROJECT.md`, "yaarian" (privacy).

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra`. **Branch:** new `agent/T-041-s7-p1-words-and-requests` from `9338b127`. **First commit:** the ordinary merge of `39b974ee` (contract S6-0; tried, no conflict), nothing else in it. Then `npm run build:shared` in `projects/yaarian`.

1. `api/errors.ts`: the five words come from the contract (`TalkRefusalCode`), not from a copied list; the strictness stays. `viewmodel/errorText.ts`: a neutral text for each (plan, section 4; no name in them).
2. New `practice/practiceApi.ts`: create, list, one, action, own state; broken off after 10 s; decides by status first and word second; an extra field from a newer server is dropped, neither shown nor logged (D-260). The accept's answer (`TalkCallView`) is read here only if P2a does not need it differently: otherwise leave it to P2a and say so.
3. `newRequestKey()` next to `generateInstallId` in `installId.ts`: a v4 UUID; no key when the source fails, and then nothing is sent.
4. `calls/rollout.ts`: `PRACTICE_SCREENS_ENABLED = false`, with a test that holds it.
5. Tests and deliberate faults: the rows P1 in 6.1, one fault that turns a test red for every promise.

About 300 lines without the merge; past 350 tell me at that moment; more than 400: stop and show me the cut. Count before you write the last tests. No change in `packages/shared` besides the merge. `CALL_ACCEPT_ENABLED`, `CALL_START_ENABLED` and `NATIVE_CAPTURE_ENABLED` are not touched. `surface.test.ts` forbids some words in every source file: run it first.

**If plan and code contradict each other, stop and show me both.** Checks: touched files, then all tests of the app (`apps/mobile`) once, typecheck, lint, `check.sh`. No backend suite. **Commands:** as in the "Commands" paragraph of `s6a2-brief.md` in the same folder; if dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way.
**Text** `data/pr-t041-s7-p1-body.md` (what this brings for users: nothing yet; what changes; tests; results; limits; no results of reviews; last line `🤖 Generated with [Claude Code](https://claude.com/claude-code)`).
Finish with: head, lines without the merge, each point with its test, results, what you are not sure of.

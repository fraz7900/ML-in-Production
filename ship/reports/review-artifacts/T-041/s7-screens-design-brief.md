# T-041 S7: the screens for asking and accepting a practice call (design only, no code)

Yaarian is a friends-first calling app. The server part of practice calls (two adults with a language in common, one asks, the other says yes, a timed call; all switched off) is nearly built. The app shows nothing of it yet. You write the plan from which Sonnet builders can build the screens in small slices.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only, narrowly):
- `ship/reports/review-artifacts/T-041/t041-s6-design.md`: sections 2, **3 whole**, 4, 5, 11 (rows 10 and 11 of the table), 12 (the line "For the screens slice"), 13 (last row), 14. `t041-s5-design.md` and `pr-t041-s5e-body.md` for what the app already does in a practice call.
- `ship/decisions.md`: D-250, D-251, D-302, D-407, D-409, D-430, D-444, D-464, D-467, D-469 (12a), D-470, D-472, D-473, D-477 (14a).
- `PROJECT.md`, "yaarian" (product rules, privacy); `docs/threat-model.md`.
- The contract: `git show 39b974ee:projects/yaarian/packages/shared/src/talk.ts`. The accept: branch `agent/T-041-s6c1-accept`, 07a4a9cb (work in progress; the design counts).

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra`, the app at `9338b127` (S5e, passed). Read the code there (`apps/mobile/src/**`: `SignedInApp.tsx`, `screens/`, `calls/`, `viewmodel/`, `sync/`, `events/`, `api/errors.ts`, `ui/`). Change no tracked file.

**The user's words, fixed:** while waiting: "Waiting for {name}. They may not see this right now. You can cancel at any time." When it could not be sent: "We couldn't send your request just now. Please try again."

**The plan answers:**
1. The way through the app, screen by screen: where one asks (from a profile found by language; there is no "talk to someone now", no random pairing, no queue: PROJECT.md), prompt and language, sending, waiting, every ending, joining; for the other person the card, wherever they are in the app, yes and "not now", a late tap; own state (`ready`, `practice_off`, `email_not_confirmed`). What is shown while practice is switched off: nothing at all.
2. The state machine of asker and asked, as pure functions with their inputs (reply, event, read, clock), so that it can be tested without a screen: the key and its repeats, the times of reading, 503, no network, leaving, a late yes, restart, a second phone, a phone clock that is wrong.
3. What is reused from the friend call and what is new; where a friend's ring and a card meet; what happens to a card during a call.
4. Every text, in simple words, with the reason where it could give something away (section 3 of the design); screen reader, large type, both platforms.
5. The five new words in the strict `ErrorBody` and an older app against a newer server.
6. The slices: each at most about 350 changed lines, half tests, in order, with files, tests and what each depends on; which can start before the server's S6c2 and S6d are done. The first one can be started at once.
7. Questions for the user, if any is really the user's: numbered, on their own, with options a and b and a recommendation. Everything else you decide.

At most about 300 lines, in simple words. If the design of the server cannot carry a good screen, or design and code contradict each other, say so at the top.

**Result:** `data/t041-s7-screens-design.md` at the root of your folder. Scratch only in `data/s7-screens/`. Commands: as in the "Commands" paragraph of `s6a2-brief.md` in the same folder as this brief; if dcg blocks a command, report code and command and do not reach the same thing in another way. No push, no install, no agents of your own beyond short searches.
Finish with: the slices in one table, the questions, the three weakest places of your plan.

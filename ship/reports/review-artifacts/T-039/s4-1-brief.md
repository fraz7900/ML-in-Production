# T-039 S4.1: the app's test screen, part 1: how it is reached, and how the two phones become friends

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know) and your plan in at most ten lines, with what in the design no longer fits today's code and with the size; then STOP until the orchestrator replies.

## What it is for
The goal of T-039: **two real Android phones hear each other in a call, before any call is switched on for users.** The command on the computer (S4.3, S4.4a to c, e) starts everything and opens the app; what is missing is the screen in the app. **This slice brings two phones from "just opened" to "friends who may call each other" with one tap on Start on each phone.** The next slice (S4.2) adds the call itself. It exists only in a development build with one variable set, never in a release.

- **Base:** branch `agent/T-039-s4-1-harness-pairing`, already made in the folder named in the message (`bcad6ac3`: all finished slices together, and the phone command); packages installed, shared code built, typecheck green. Nothing of the merge is yours to change. No fetch.
- **Read in the main checkout** `/home/fraz79/projects/paseo-trial-repo` (read only): the design `ship/reports/review-artifacts/T-039/t039-s4-harness.md`, sections 0, 1, 2, 5 (row S4.1), 6. **It was written before T-033, T-041 and T-048 changed the app and the server:** check every file, line and route it names. D-265, D-293, D-342, D-400, D-404 in `ship/decisions.md`; `PROJECT.md` (product rules).

## Build (tests first), as in the design
1. **Entry** (`index.ts`): the harness only by a `require` inside `if (__DEV__ && process.env.EXPO_PUBLIC_CALL_HARNESS === "1")`; order of guard and globals kept.
2. **The three bundle tests** of section 1: the real `index.ts` as a release graph holds nothing of `dev/`; the control with `dev: true` does; nothing in `src/` or `App.tsx` reaches `dev/`.
3. **`AppRoot` gets an optional `screens`** (`signedOut`, `signedIn`) with today's screens as defaults: the only change in shipped code. Everything that T-033 built into `AppRoot` stays exactly as it is.
4. **`dev/CallHarness.tsx`:** one Start button with the text of section 2; after it each step in plain words, one line, and the way out when it stops.
5. **`dev/pairing.ts`:** the seven steps of section 2 as a pure module on a small interface that `ApiClient` satisfies. Points that changed since: the list of people refuses a request without a filter (use the first language and interest of the catalogue that both phones chose); an account without a sign-in is not shown (T-048 S6); the same phone may replace its old account (T-048 S3a); the refusal words of requests. Every step polls and has a limit; a lost event stops nothing. Exactly one other account, otherwise `pairing_ambiguous`.
6. The microphone is asked for before any call (the permission of the Android bridge).
7. `privacy.test.ts`: in `dev/` nothing logs yet; the harness shows no handle, id, address or token.

## Tests
With fakes: a lost event at each step; two other accounts; the warm-up refused at first; microphone denied; signed out in the middle; the app closed and opened again in the middle (it goes on where it was); both phones doing each step at the same moment; the other phone starting a minute later. One test runs `pairing.ts` with two Node clients against the real backend (as `scripts/e2e-consent-call.ts` starts it, with the settings of the phone command): both end at `mutual: true`. Each turns red without its line (samples).

## Limits
- About 420 lines with tests; past 480 tell me first and propose a cut. The three switches (`rollout.ts`, `captureConfig.ts`) stay `false`. No change under `packages/shared/**`, the server, `package.json`, no new package, no Gradle.
- **Not here:** the call, accepting, statistics, the reading line (S4.2), measuring (S4.4d).
- Checks: the touched mobile tests with 2 workers, then the full mobile suite once (about 20 s), typecheck, lint, `bash scripts/check.sh`, the one end-to-end test; independent parts side by side. The ordinary local stack is running; start, stop or change no container. No phone, no `adb`.
- WIP commits stay local; push once, when all is green; no pull request; text `data/pr-t039-s4-1-body.md`, without results of reviews.
- Commands (D-331): write tool for files, full paths, short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`; scratch only in `data/<name>` at the root of the folder, cleaned with `agent-scratch-clean`; a blocked command is reported, nobody uses `dcg allow-once`. No install, no `shipctl`, no memory files, no other agents. Nobody pushes to `main`, force-pushes or deletes it.

Finish with a short message: head, lines, what each test proves, results, what the person sees on the phone step by step, open points for S4.2.

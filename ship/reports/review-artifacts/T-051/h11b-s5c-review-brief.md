# Review: T-048 S5c and T-051 H11b (two small fix passes in the app), fresh Opus, a delta review

Yaarian is a friends-first calling app. Five slices about signing out and registering (T-048 S5a, S5b) and two about "please update" and the invitation code (T-051 H12b, H11) passed; these two passes close their MINOR points. You wrote none of it. Only the fix commits are judged.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`; the briefs `ship/reports/review-artifacts/T-048/s5c-brief.md` and `T-051/h11b-brief.md`; the findings in `data/reviews/t048-s5a2-opus-r1.json`, `t048-s5a3-opus-r1.json`, `t048-s5b-opus-r1.json`, `t051-h12b-opus-r1.json`, `t051-h11-opus-r1.json`; probes with a REAL React (use them again) in `ship/reports/review-artifacts/T-048/s5-opus-r1/` and `T-051/h11-opus-r1/`; the contract `packages/shared/src/access.ts`; the builder's texts `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/pr-t048-s5c-body.md` and `pr-t051-h11b-body.md` (claims to be checked).

**Your folder** is in my message: `git switch --detach b4df189f`, `npm run build:shared` in `projects/yaarian`.

| Slice | Diff | Old points | New ids | Result file |
|---|---|---|---|---|
| S5c | ac9dcc2f..ec8b5a58 | F-T-048-371 to 374, 381, 382, 396 to 399 | F-T-048-411 to 420 | `data/t048-s5c-opus-r2.json` |
| H11b | ec8b5a58..b4df189f (with the plain merge of 67f35029) | F-T-051-41 to 43, 51 to 54, and 61 seen from the app | F-T-051-101 to 110 | `data/t051-h11b-opus-r2.json` |

**Look hardest at**
1. **The registration as a whole, once more, with everything together:** question, code, taken handle, lost reply, locked fields, an empty field after a refusal (does the person see that something happened?), a second registration right after. Never stuck, never untrue, no account closed without a yes for exactly this registration.
2. **The Android back button:** every screen it now answers, and every screen where it must stay as it was; a listener that is left behind; a call on top.
3. **Loading again when the notice goes:** once, only what was refused as too old, no storm, nothing of an earlier account.
4. **Real React:** the notice and the questions are said once on iOS, also when the profile finishes loading beneath; what Android's live lines say, and what is out of reach beneath a cover. The builder had only the test shim for this.
5. Tests that were changed on purpose (381, and one of H11 for the empty field): is anything lost?
6. Faults of your own, an own cache folder for each; prove that each has loaded.

**Checks:** the touched tests and their neighbours; typecheck, lint. No full app run (clean: 3452). At most 4 workers, one run at a time.
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no `xargs`, no variable in a redirect, no `rm`/`mv`. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t051-h11b-opus-r2/` at the ROOT of your folder, copies without links; leave it until I write that my copy is made (jest caches in `cache/`, copies of source in `copies/`). No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal or device details in result files.
A BLOCKER or MAJOR needs a saved reproduction. Result files in the form of `data/reviews/t053-s2a3-opus-r2.json`; a finding's id must belong to the task of its file. Do not stop for a read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers, what you did not verify.

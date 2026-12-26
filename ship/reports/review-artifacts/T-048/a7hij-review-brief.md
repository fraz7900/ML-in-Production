# Review: back in the app, the check, and "Report message" (T-052 A7h, A7h2, T-048 A7i, A7j), fresh Opus

Yaarian is a friends-first calling app; the first outside test has friends and chat, no calls. These four small slices are the last repairs of the app before the test. A7h and A7h2 are by one builder, A7i and A7j by another model (Gemini). You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`; D-528, D-529, D-533, D-535 in `ship/decisions.md`; the briefs `ship/reports/review-artifacts/T-052/a7h-brief.md`, `T-048/a7i-brief.md`, `T-048/a7j-brief.md`; the builders' texts `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/pr-t052-a7h-body.md`, `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/data/pr-t048-a7i-body.md`, `pr-t048-a7j-body.md` (claims to be checked); the results `data/reviews/t052-a7f-opus-r1.json`, `t052-a7f2-opus-r1.json`, `t048-a7e-opus-r1.json`, `t048-a7g-opus-r1.json`; probes with the real React `T-048/a7g-opus-r1/`, `T-052/a7f-opus-r1/` (READMEs there); `projects/yaarian/docs/client-sync.md`.
**Your folder** is in my message: `git switch --detach 18912aac`, `npm run build:shared` in `projects/yaarian`.

| Slice | Diff | Points | New ids | Result file |
|---|---|---|---|---|
| T-052 A7h | 33f847da..3c08c712 | D-533, F-T-052-336 to 338, 340 | F-T-052-381 to 390 | `data/t052-a7h-opus-r1.json` |
| T-052 A7h2 (tests) | 3c08c712..be1b36c7 | F-T-052-346, F-T-048-527, 528 | F-T-052-391 to 395 | `data/t052-a7h2-opus-r1.json` |
| T-048 A7i | 33f847da..c3ab5a87, joined with be1b36c7 in 60b801db | F-T-048-492, 536 to 540, and: a question without an answer is asked again after 60 s | F-T-048-561 to 575 | `data/t048-a7i-opus-r1.json` |
| T-048 A7j | 60b801db..18912aac | "Report message" opens its form | F-T-048-576 to 590 | `data/t048-a7j-opus-r1.json` |

**Look hardest at**
1. **The return (A7h):** missed messages are there at once, on a good and on a bad network; nothing old wins; how many requests does a return cost now, a person who looks into the app every ten seconds, a thousand phones after a restart?
2. **The search:** the hole of 336 in random orders; a list that is left alone: what stays on it that is wrong, and what happens on a tap.
3. **The check (A7i):** random orders of connections (refused, accepted and lost after 0 to 20 s), sleep, a clock set back or forward, returns, suspension and lift at every moment, answers lost or late. Longest time until a suspended person knows; never an active one shut out; questions and connections in an hour; ten returns in ten seconds; a thousand phones after two restarts. The builder's numbers come from a model of its own, not from the app: compare them with the app.
4. **"Report message" (A7j):** the id that is sent is always that of the message that is shown; a chat that is hidden, not taken away: can anything in it be reached, heard or tapped, does it go on reading, does it hold the guards; back to the same place with the words that were being written; words typed for one message that appear at another; a call, "please update", a suspension, a deletion on either side while the form is open; after sending.
5. **The walk (A7h2):** the reviewer's mistakes with dead buttons and fields are red now; is anything allowed to do nothing that should do something?
6. The joining in 60b801db. Older tests that were changed: is anything of value lost?
7. Everything drawn with the real React. Faults of your own, an own cache folder for each, each proven loaded.

**Checks:** the touched tests and their neighbours, typecheck, lint. No full app run (the builder runs it at this head). At most 4 workers, one run at a time; others run tests too. Scratch only in `data/t048-a7hij-opus-r1/` at the ROOT of your folder, without links.
**Commands and the way to finish** as in `T-052/e9c-review-brief.md`: short plain ones, no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, never `npx`; long runs as background commands whose log you read when they end (not the Monitor tool); a dcg block is reported and not walked around. Leave your scratch until I write that my copy is made. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public.
A BLOCKER or MAJOR needs a saved reproduction. `line` is one number; `decision` null; status `open`, `fixed`, `deferred`, `regressed`. Points of another task than the file's go into its summary. No read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers, what you did not verify.

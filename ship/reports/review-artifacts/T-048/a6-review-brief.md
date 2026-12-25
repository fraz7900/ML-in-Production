# Review: the app fixes after Astra's groups A6 and A7a (T-048 A6a1, A6a2, A6b, T-051 A7), fresh Opus, round 1

Yaarian is a friends-first calling app. The second reviewer (Astra) found four MAJOR in app slices that Opus had passed: a request that starts after a suspension (F-T-053-351), an old renewal that uses up the only check (F-T-048-441), a late report answer that speaks through the "please update" cover (F-T-051-236), the invitation code asked for after wrong answers (F-T-051-246), and smaller points. These four slices repair them. You wrote none of it. Only the fix commits are judged.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`; D-517 to D-519 in `ship/decisions.md`; the briefs `ship/reports/review-artifacts/T-048/a6-fix-brief.md`, `T-051/a7a-fix-brief.md`; Astra's results `data/reviews/t053-s2a-astra-r1.json`, `t053-s2a3-`, `t048-s5a1-`, `t048-s5a4-`, `t048-s5b-`, `t051-h12b-`, `t051-h11-`, `t051-h11b-astra-r1.json`; its probes with a real React in `ship/reports/review-artifacts/T-048/astra-a6/` (its README lists every path on which a sign-in is lost) and `T-051/astra-a7a/`: use them again; the builder's texts in `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/`: `pr-t048-a6a1-body.md`, `pr-t048-a6a2-body.md`, `pr-t048-a6b-body.md`, `pr-t051-a7-body.md` (claims to be checked).
**Your folder** is in my message: `git switch --detach 39b4afe8`, `npm run build:shared` in `projects/yaarian`.

| Slice | Diff | Points | New ids | Result file |
|---|---|---|---|---|
| A6a1 | f6128ce2..658720ff | F-T-053-351 | F-T-048-466 to 470 | `data/t048-a6a1-opus-r1.json` |
| A6a2 | 658720ff..a1fc1a1c | F-T-048-441, 442, F-T-053-352 | F-T-048-471 to 475 | `data/t048-a6a2-opus-r1.json` |
| A6b | a1fc1a1c..1afa7c41 | F-T-048-421, 422, 425, 447, 448, F-T-053-361 | F-T-048-476 to 485 | `data/t048-a6b-opus-r1.json` |
| A7 | 1afa7c41..39b4afe8 | F-T-051-236 to 239, 246, 247, 256 | F-T-051-296 to 310 | `data/t051-a7-opus-r1.json` |

Points of another task than the file's go into its summary with their status, not into the list.

**Look hardest at**
1. **351:** nothing of an ended or suspended session goes out, whatever comes late; and nothing that MUST go out is stopped: the status question, the renewal, sign-out, deletion and its second question, the box of failed reports and blocks (also after a lift), a report that is on its way at the very moment. The builder is not sure which client the runtimes (calls, practice) have captured: find out.
2. **441, 352, 442:** random orders of socket failures, renewals (slow, lost, refused), status answers, returns to the app: at most one renewal out, one check after three failures always sent after them, no storm, never signed out without our own word; the random part never makes the first check late.
3. **421, 422:** the saved sign-in: every damaged or old form; what the person sees and can do; can anybody be locked out who was not before, or be signed in as somebody else? "An unreadable sign-in can only be given up" (the builder): is that right when the storage is only locked for a moment?
4. **448:** the limit of a registration and a late 201: an account that nobody knows of, two of them, a code that is used up.
5. **425:** the sentence: true, simple?
6. **236:** go through every place that speaks, with every cover on top, by hand and by the builder's list.
7. **246:** word and status for all replies: does any reply that worked before get worse words now, or lose its meaning (calls, practice, consent)?
8. Tests that were changed on purpose: is anything lost? Faults of your own, an own cache folder for each; prove that each has loaded.

**Checks:** the touched tests and their neighbours, typecheck, lint. No full app run (clean: 3618). At most 4 workers, one run at a time; others run tests too.
**Commands and the way to finish** as in `T-052/e9c-review-brief.md`: short plain ones, no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, never `npx`; long runs as background commands whose log you read when they end; a dcg block is reported and not walked around. Scratch only in `data/t048-a6-opus-r1/` at the ROOT of your folder, without links; leave it until I write that my copy is made. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public.
A BLOCKER or MAJOR needs a saved reproduction. `decision` null; status `open`, `fixed`, `deferred`, `regressed`. No read-back: start, and finish with a verdict for each slice, the status of Astra's points, new findings in one line each, your answers, what you did not verify.

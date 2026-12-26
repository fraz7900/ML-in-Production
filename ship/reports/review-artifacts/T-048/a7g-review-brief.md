# Review: the app's last small repairs before the first test (T-048 A7g, A7g2), fresh Opus

Yaarian is a friends-first calling app; the first outside test has friends and chat, no calls. A7g joins the app's line with our own walk through all screens (real React) and puts the question after a lost connection under the one rule for the check. A7g2 settles three small points. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`; D-528, D-529 in `ship/decisions.md`; the briefs `ship/reports/review-artifacts/T-048/a7g-brief.md`, `a7d-brief.md` (point 1: the one rule); the builder's text `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/pr-t048-a7g-body.md` (claims to be checked); the results `data/reviews/t048-a7d-opus-r1.json`, `t052-a7c-opus-r1.json`; probes with the real React `T-048/a7cd-opus-r1/` (README there; `watch.test.ts`, `orders.test.ts`, `way-out.test.ts`); `projects/yaarian/docs/client-sync.md`; on the server `auth/revocations.ts` and `events` (when does it close a socket?).
**Your folder** is in my message: `git switch --detach 33f847da`, `npm run build:shared` in `projects/yaarian`.

| Slice | Diff | Points | New ids | Result file |
|---|---|---|---|---|
| A7g | 39e70e17..b0a69987 (with the merge b1a27d3b of 15253178) | F-T-048-507, 508, 509 | F-T-048-536 to 550 | `data/t048-a7g-opus-r1.json` |
| A7g2 | b0a69987..33f847da | F-T-048-506, 510, F-T-052-321 | F-T-048-551 to 560 | `data/t048-a7g2-opus-r1.json` |

Another reviewer judges A7f, A7f2 and A7e (`ff150c47..39e70e17` and `15253178`) at this moment; do not repeat that.

**Look hardest at**
1. **The one rule, now without an exception:** random orders of connections (refused, accepted and closed at once, standing 1, 9, 11 seconds, half dead), renewals, sleep, returns, Wi-Fi to mobile, suspension and lift at every moment. The longest time until a suspended person learns it, awake; the longest time until a good person has messages again; the number of questions and connections in an hour; a thousand phones after a quick restart and after an hour without a server. Compare with the builder's numbers.
2. **The 10 seconds** that a connection must stand: a suspension that closes the socket 3 seconds after its opening; a server that is restarted twice in a minute; a mobile network that cuts every 8 seconds: what does the person notice?
3. **The dead key while a deletion is unknown (507):** nothing by itself; every tap does what it says; the way out in every state (suspended, too old, offline).
4. **The joining:** nothing of A7f, A7f2 and A7e is lost; the walk still fails for mistakes that you plant (five, at places of your choice).
5. **506:** what is not drawn beneath the delete screen: is anything lost by it when the screen goes (words, a place in a list, a question)?
6. Faults of your own, an own cache folder for each, each proven loaded.

**Checks:** the touched tests and their neighbours, typecheck, lint. No full app run (clean: 3710). At most 4 workers, one run at a time. Scratch only in `data/t048-a7g-opus-r1/` at the ROOT of your folder, without links.
**Commands and the way to finish** as in `T-052/e9c-review-brief.md`: short plain ones, no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, never `npx`; long runs as background commands whose log you read when they end; a dcg block is reported and not walked around. Leave your scratch until I write that my copy is made. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public.
A BLOCKER or MAJOR needs a saved reproduction. `decision` null; status `open`, `fixed`, `deferred`, `regressed`. Points of another task than the file's go into its summary. No read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers, what you did not verify.

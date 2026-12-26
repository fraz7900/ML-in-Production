# T-052 F5e S review
Reviewed 74e78f3630b5d51e07f7ac389dec5e8a158bbb83..bc70285ab964994adf1fca5b07679b69b3bb9b79. All paths relative to the worktree root. Leave these files in data/f5e-s and build shared first. Each label produces its own .log. Each run uses one worker and no Jest cache. Omit generated cache directories when copying.

## F-T-048-790
Run `python3 data/f5e-s/run.py wait waitbase`. The two 403 cases fail only at head. Send a report and go Back. A simulated 403 suspended then active rebuilds the screen. The profile fails with 500. The report returns 204. Retry the profile and let it fail again, wait 120 simulated seconds and sign out. No thanks before sign-out at head. Base presents once. The other six tests compare overlapping roots, nested publication and Block retry. A subscriber after the clear receives the same final snapshot twice, with no repeated presentation. No old filled live line on the third mount.

Run `python3 data/f5e-s/run.py check checkbase` for the broader matrix. The six failed, held and late403 cases fail only at head and do present once on eventual profile recovery. Both overlap cases fail only on base. The gap and sameTick cases log observations on both revisions. With no mounted fallback there is no takeover. Two answers before presentation share one slot. Neither behavior changed. The close cases use another account ID with the old POST still outstanding.

Base uses the two original files from git show 74e78f36:projects/yaarian/apps/mobile/src/{SignedInApp.tsx,viewmodel/safetyOutbox.ts} under base/ via faulty.js. Only those product files changed. See marks.txt.

## Controls
- `python3 data/f5e-s/run.py receipt near` for the eight unchanged F5d cases and the 234 focused tests including all 17 F5e cases.
- `python3 data/f5e-s/run.py old saved` for 42 F5 and 26 F5d scoped cases. Logs include observations. Clear mock histories between cases because T3 and M5 count earlier iOS calls otherwise. Excludes unrelated random walks and backlog cases.
- `python3 data/f5e-s/run.py noPublish noMark replay` then `python3 data/f5e-s/run.py form noClear reuse` then `python3 data/f5e-s/run.py noDismiss noTab noProfile`. Faults injected singly into memory with runtime file marks. Failures in order 1, 3, 0, 13, 1, 1 out of 17 and 0, 1, 12 out of 98. Replay still passes alreadySaid to LateReportThanks. NoDismiss retains an already said record but the form hides it and the remounted line suppresses it. NoProfile says it while loading and the line then vanishes on transition. A fix must retain visibility after fast loads as well.
- Workspace npm run typecheck passed. No live backend, phone, native speech, lint or full suite run by S.

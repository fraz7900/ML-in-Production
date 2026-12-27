# F5h: a thanks nobody took is kept by the outbox (T-048), app only

Part of: the app for the first small test (`docs/project-map.md`). Fix pass of F5g; the review after it is the last delta round. Branch `agent/T-048-f5h-kept-thanks` from `d8b6aeadc626bc7d3624d8e2e000c987ff70729b`.
Findings: F-T-048-802 (MAJOR, `data/reviews/t048-f5g-astra.json`) = F-T-048-807 (`data/reviews/t048-f5g-opus.json`), and the older F-T-048-797 with the same cause. Reproductions beside this file in the main checkout, read only: `f5g-s/orders.test.ts` (modes `bar`, `bar-timeout`; `REPLAY.md`), `f5g-o/g.test.ts` ("barred, 204, lifted, 500" and "barred, 204, 500, lifted").
Files: `apps/mobile/src/viewmodel/safetyOutbox.ts`, `apps/mobile/src/SignedInApp.tsx`, new `apps/mobile/__tests__/f5hApp.test.ts`. Nothing else. If you need another file or an older test must change: stop and ask.

**The fault.** A report runs out of time and is sent again. The account is suspended, so every app screen is gone. The first request's 204 arrives: the outbox records it, but the listener that puts a thanks into the waiting place lives in `SignedInApp.tsx` (`onSent`, `fallback: true`), and nobody listens. The suspension is lifted. Since F5g the failed second attempt rightly adds no thanks, so there is none at all.

**The repair, one rule: the outbox itself keeps a thanks that nobody took.** At the end of `sent()`, after the listeners, an `unseen` report receipt whose thanks was not claimed is put into the waiting place by the outbox (`queueThanks`). The report half of the listener in `SignedInApp.tsx` goes away; its Block half (`reloadFriends`) stays as it is. With the app on screen nothing changes: same receipt, same moment, same count. `ReportPanel.tsx` stays untouched. Correct the comments that name the app's listener as the one who queues.

**Must stay true** (tests, iOS and Android, with and without words, through the real app as in `f5gApp.test.ts`):
1. Barred, 204, lifted, second attempt fails (500; and run out of time): exactly one thanks after the lift.
2. Barred, 204, second attempt fails, lifted (797): exactly one.
3. 204 before the suspension, then lifted, then failure: exactly one.
4. No suspension: the F5g orders stay at one, also under a cover and after leaving the form.
5. Sign-out or an ended sign-in while a thanks waits: nothing is said or kept afterwards.
6. Nothing is said while the suspended notice stands.
If two real 204s come for two accepted reports, one or two thanks are both right: note it, do not repair it.

**Order of work.** Read-back in five lines, then wait for "go". First commit: `f5hApp.test.ts`, with 1 and 2 red (say how many) and the rest green on the start code. Second commit: the repair, all green, the tests unchanged. Then plant these faults one by one, each proven loaded by a mark in a file, and give a table: (a) the outbox queues also a claimed thanks; (b) it queues only while a listener exists; (c) it queues for a receipt that is not `unseen`; (d) both the outbox and `SignedInApp` queue; (e) it queues before the listeners run.
Checks: the whole app suite in two shards side by side (`npm test -- --maxWorkers=2 --shard=1/2`, `2/2`), `npm run typecheck`, `npm run lint`. Not run is written as not run.

**Rules.** Scratch only in `data/f5h/`, and LEAVE it until I say I copied it. No `rm`, `mv`, `sed`, `perl`, heredoc, `npx`, no `git checkout` of files, no variable in a redirect; no fetch, install, container or PR. Never push to main, no force-push. A dcg block or a refused request: stop, report code and command, no other way (own edits in your own folder may be made with the Edit tool, D-162, D-583). Asking for escalated permission is the normal way out of your sandbox. `services/backend/.vitest/` in this folder is not yours: leave it and do not commit it. Commit trailer: `Co-Authored-By: Codex <noreply@openai.com>`. At the end push your own branch by name and report: commits, counts, fault table, what was not run.

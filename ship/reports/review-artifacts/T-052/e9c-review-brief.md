# Review: T-052 E9c (a lost answer to a deletion) and the contract's repair, fresh Opus, round 2, a delta review

Yaarian is a friends-first calling app; a person can delete the account in the app. Round 1 failed E9a: when the account was deleted and only the answer was lost, the app threw its key away, so the promised second try could not be made (F-T-052-111). This pass repairs it and closes 11 small points. You wrote none of it. Only the fix commits are judged.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`; the contract `packages/shared/src/deletion.ts` at `6bf614ae`, every sentence; D-506, D-510 in `ship/decisions.md`; `ship/reports/review-artifacts/T-052/e9c-brief.md`; the findings `data/reviews/t052-e0a-opus-r1.json`, `t052-e9a-`, `t052-e9b1-`, `t052-e9b2-opus-r1.json`, `t053-s2b-opus-r1.json`; probes with a real React in `ship/reports/review-artifacts/T-052/e9-opus-r1/` (use them again, `lost.probe.test.ts` first); the builder's text `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/pr-t052-e9c-body.md` (claims to be checked).

**Your folder** is in my message: `git switch --detach da8182d6`, `npm run build:shared` in `projects/yaarian`.

| Slice | Diff | Old points | New ids | Result file |
|---|---|---|---|---|
| E0a-2 | 7e1bdb97..6bf614ae | F-T-052-106 to 108 | F-T-052-156 to 160 | `data/t052-e0a2-opus-r2.json` |
| E9c | 7b1f33c0..da8182d6 (with the plain merge of 6bf614ae) | F-T-052-111 to 115, 121, 131 to 135 (F-T-053-271 in the summary) | F-T-052-141 to 155 | `data/t052-e9c-opus-r2.json` |

**Look hardest at**
1. **A deletion that nobody wants, above all else:** can any 401, at any time, in any state, lead to `DELETE /v1/account` without a tap on "Delete for good" for exactly this account and this sign-in? After "Not now"? After a sign-out, a new registration, another account, a new start?
2. **The builder's own doubt:** the app gives up after 10 seconds while the server may still be at work (its limit is 5 seconds, but the request may arrive late). An "active" that was asked in between takes "We don't know" away, and the next 401 then ends the sign-in without asking again. How likely, what does the person read, and what is the smallest right rule (for example: "active" counts only when it was asked long enough after the request)?
3. **111 in random orders** of request, answer, lost answer, socket end, status question, renewal, 401, 503, "Not now", a call, a suspension: at most one question out, no loop, never "deleted" without our own 200, never stuck.
4. **One place for the screen:** nothing read twice; a call that rings after the failure is on top and can be taken; the app beneath is out of reach; a suspended and a banned person.
5. **Clear first, then the sentence:** a crash or a failing store in between; the date.
6. Tests that were changed on purpose: is anything lost? Faults of your own, an own cache folder for each; prove that each has loaded.

**Checks:** the touched tests and their neighbours, typecheck, lint. No full app run (clean: 3552). At most 4 workers, one run at a time; others run server tests.
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no backtick, no `xargs`, no variable in a redirect, no `git checkout` of files, no `rm`/`mv`. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t052-e9c-opus-r2/` at the ROOT of your folder, copies without links; leave it until I write that my copy is made (jest caches in `cache/`, copies of source in `copies/`). No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal or device details in result files.
A BLOCKER or MAJOR needs a saved reproduction. Result files in the form of round 1. Do not stop for a read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers, what you did not verify.

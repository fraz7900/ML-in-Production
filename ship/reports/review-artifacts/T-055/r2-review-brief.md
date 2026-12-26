# Review, round 2: the bio and the question, contract and app, repaired (T-055), fresh Opus

Yaarian is a friends-first calling app; the first outside test has friends and chat, no calls. Round 1 failed the contract, b3 and b4 (F-T-055-1, 16, 17, 31 MAJOR). The contract was repaired by the orchestrator, the app by another model (Gemini). You wrote none of it. This is a delta review: the old ids, and what the repairs themselves break.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`; D-534 to D-536 in `ship/decisions.md`; `tasks/T-055.md`; `ship/reports/review-artifacts/T-055/r1-review-brief.md` (what the first round looked at), `b5-brief.md`; the results `data/reviews/t055-0-opus-r1.json`, `t055-b3-opus-r1.json`, `t055-b4-opus-r1.json`; the probes `T-055/opus-r1/` (README there); the builder's texts `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/data/pr-t055-b5-body.md` and `pr-t055-b6-body.md` (claims to be checked).
**Your folder** is in my message: `git switch --detach 5bc63404`, `npm run build:shared` in `projects/yaarian`.

| Slice | Diff | Old ids | New ids | Result file |
|---|---|---|---|---|
| 0 contract (CRITICAL `packages/shared/**`) | cbc54ab7..78f44b52 | F-T-055-1 to 7, 9 (8 is a question to the user) | F-T-055-51 to 60 | `data/t055-0-opus-r2.json` |
| b5 | 4d1a5fa8..af39e0c5 (with the merge of 78f44b52) | F-T-055-16 to 22, 31, 32 | F-T-055-61 to 75 | `data/t055-b5-opus-r1.json` |
| b6 | af39e0c5..5bc63404 (tests, and the merge of 5c41c198) | F-T-055-23, 33 | F-T-055-76 to 80 | `data/t055-b6-opus-r1.json` |

The look (T-054, up to 5c41c198) is reviewed by somebody else at this moment; of the merge judge only the joining.

**Look hardest at**
1. **The rules for the bio, second version:** every example of finding 1 and 2, and new ones of your own in the scripts of the start (English, Urdu, Punjabi in both scripts, Hindi, Bengali, Arabic, Persian) and in others; numbers that hide behind an "honest" form (years, dates, hours, thousands); sites with new endings and in small and capital letters; what is refused that an honest person writes. Is the head of the file true now? The worst time, also on the app's engine as far as you can tell (compile the patterns with `hermesc`).
2. **Tidy:** `tidyBio` twice is the same as once, for a million random texts with marks, joiners, unseen signs; app and server judge the same text alike; the count.
3. **Old bios:** a card, a page of the search, the own profile, the form with a bio of an earlier rule: shown, kept, only judged when changed; and the other side: can a `StoredBio` harm the reader's screen (320 units of anything)?
4. **The form:** the profile read anew, slow, failing, twice, after a cover or a return to the app; two phones; staff empty the bio between opening and saving; `bio` is sent only if changed (also: changed and changed back); a language that the list no longer has; the question before leaving, with back button, tabs, a call, a sign-out, a suspension; no word lost, nothing erased.
5. **Unknown ids** everywhere (lists, answers, events, opener), and that a real mistake of the server is still noticed.
6. **32:** the friends list and the new friendship in every order.
7. **The joining in 5bc63404:** one tap sends the first hello, "Choose other words", "Ask a question", "In their own words", names of languages: together, on a profile of somebody with and without a bio, with nothing in common.
8. Everything drawn with the real React, light and dark, and pressed. Faults of your own, an own cache folder for each, each proven loaded.

**Checks:** the shared tests, the touched app tests and their neighbours, typecheck, lint. No full app run (clean: 3808). At most 4 workers, one run at a time; others run tests too. Scratch only in `data/t055-opus-r2/` at the ROOT of your folder, without links.
**Commands and the way to finish** as in `T-052/e9c-review-brief.md`: short plain ones, no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, never `npx`; long runs as background commands whose log you read when they end (not the Monitor tool); a dcg block is reported and not walked around. Leave your scratch until I write that my copy is made. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public.
A BLOCKER or MAJOR needs a saved reproduction. `line` is one number; `decision` null; status `open`, `fixed`, `deferred`, `regressed`. No read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers, what you did not verify.

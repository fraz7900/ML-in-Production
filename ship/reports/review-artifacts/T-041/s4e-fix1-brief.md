# T-041 S4e, fix pass 1

You know this slice; no read-back. Branch `agent/T-041-s4e-waiting-words`, start from `1761dbf9`, new commits only.
Fresh Opus FAIL with one MAJOR, which comes from my brief, not from you. In the main checkout: `data/reviews/s4e-opus-r1.json` (781 to 786); reproductions `ship/reports/review-artifacts/T-041/s4e-opus-r1/`. First commit the reproduction as a failing test.

1. **781 (MAJOR):** the token route answers `not_accepted` after a hang-up and `not_friends` after a block; only the first got the text "The call ended.", so the two can be told apart. **Every 403 of the token route now counts as "ended"**, whatever its code, also an unknown one. The test goes over all codes of the contract and one unknown. Check that no other status or path (the accept, a read of the call, the 404) tells the two apart in a text; if one does and it is old, tell me and change nothing.
2. **785:** bring `docs/call-lifecycle.md` up to date.
3. **783:** one sentence in the text of the pull request: the app's 20 s and the server's 30 s start at different moments, so the third text can be missed; then the plain one is shown.
4. **782:** also into that text, as a point for the logged test with a real LiveKit.
5. **784:** the live region works on Android only: say so in the code comment and the text; no iOS code now (it belongs to the screens of practice calls).
6. **786** is old and goes to the backlog (the `ended` event names its cause). Nothing to do.

Typecheck, lint, mobile tests, `bash scripts/check.sh`; at most 2 workers. Push once; no pull request; `data/pr-s4e-body.md` up to date. Commands as in D-331: this time really no heredoc, also not for edits; use the Edit tool. A blocked git command: report the code and wait. No `git fetch`, no install. Finish with a short message: head, results, open points.

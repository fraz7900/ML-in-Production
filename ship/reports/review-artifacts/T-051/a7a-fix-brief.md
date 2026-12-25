# App fixes after the second reviewer's group A7a (F-T-051-236 to 239, 246, 247, 256)

Astra passed S5c and H11b and failed H12b (236) and H11 (246), each on one point. Results in the main checkout: `data/reviews/t051-h12b-astra-r1.json`, `t051-h11-astra-r1.json`, `t051-h11b-astra-r1.json`; reproductions with a real React in `ship/reports/review-artifacts/T-051/astra-a7a/`.

**Branch:** `agent/T-051-a7-fixes` from the head of A6b. The first commit: the reproductions as red tests.
1. **236 (MAJOR):** beneath any cover or question nothing speaks, whatever answer still comes: a panel asks at the moment of speaking whether it is covered, not when it was drawn. One place for all panels (chat report, block, practice, the box of reports); a test that goes through every caller of the announcing function with a cover on top.
2. **246 (MAJOR):** the code is asked for, or called wrong, only after exactly 403 with `invitation_required`. The same pair rule for `client_too_old` (403) and for every other word that leads to a specific act or advice; A6b's point 3 has the sentences, so one helper for both.
3. **237:** the question whether the app is still too old is asked past every cache (`cache: "no-store"`); the server's half (no-store and Vary on the catalog) goes on the list for the server.
4. **238:** when the notice goes because the server no longer refuses, "Please update Yaarian." goes everywhere, also from a form or a message that was refused; the draft stays, nothing is sent again by itself.
5. **239:** a successful catalog read of a new start counts as the answer. **256:** the listeners belong to the notice they follow.
6. **247:** while the app is not in front, the code field shows no code (it comes back with the app); look whether the app has a general cover for the task switcher: if a few lines give one for ALL screens (chats are more private than a code), tell me what it would take and do not build it here.
About 250 lines with tests; count before the last ones; past 350 stop with the cut. App only. Checks, commands and the way to finish as in `T-048/a6-fix-brief.md`. Text `data/pr-t051-a7-body.md`.

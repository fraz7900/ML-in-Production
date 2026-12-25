# T-051 H11b: the points of the review of H12b and H11 (app)

Both passed (`data/reviews/t051-h12b-opus-r1.json`, `t051-h11-opus-r1.json` in the main checkout: each finding has its proposed repair; probes and faults in `ship/reports/review-artifacts/T-051/h11-opus-r1/`). The contract got a repair of its own (H10-0b): more reads are open to an app that is too old, and a pasted code may hold invisible marks. Red test first for each point.

**Branch:** `agent/T-051-h11b-points` from `ec8b5a58` (T-048 S5c), then a plain merge of `agent/T-051-h10-0b-contract` (its head is in my message); `npm run build:shared`.

1. **52:** "This code doesn't work" belongs to the code that was refused: it shows only while the field still holds exactly that code. Changing it takes the words away; they do not come back by themselves.
2. **51:** both errors of the code, and the other errors of the registration, are said on Android (a live line); iOS says them once, not twice.
3. **53:** an empty field is no wrong code: the registration goes out without one, and the server answers for itself.
4. **41:** when the notice goes because the server no longer refuses, what had failed while it was there is loaded again, once.
5. **43:** the report and block panel of a practice card knows that the notice (or a question) covers it.
6. **The notice at a start:** iOS says it twice when the profile finishes loading beneath it (cause of F-T-048-372). S5c gave the question one fixed key; the notice needs the same if it has not got it. One test for both.
7. **42, 54:** the missing tests, each red with the reviewer's fault (own cache folder each, proof that it has loaded).
8. **61, seen from the app:** with the reads open again (own profile, friends, requests, a person's profile, chats), an app that is started anew while too old gets past the waiting screen after "Not now", and blocking, reporting and declining work through the screens. One test with a server that answers as the contract says. The app needs no change for it; if it does, tell me.

About 200 lines; past 300 stop with the cut. App only. The checks (full app run once with `--maxWorkers=4`), the rules for commands and the way to finish are those of `h11-h12b-brief.md`. Text `data/pr-t051-h11b-body.md`.

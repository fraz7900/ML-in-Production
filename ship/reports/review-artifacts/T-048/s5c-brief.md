# T-048 S5c: the small points of the review of S5a and S5b (after T-051 H11, on the same line)

All five slices passed (`data/reviews/t048-s5a2-opus-r1.json`, `t048-s5a3-opus-r1.json`, `t048-s5b-opus-r1.json` in the main checkout: each finding has its proposed repair; probes and faults in `ship/reports/review-artifacts/T-048/s5-opus-r1/`). This pass closes the MINOR points before the second reviewer looks. Red test first for each that can be tested.

**Branch:** `agent/T-048-s5c-points` from the head of `agent/T-051-h11-invitation-code`.

1. **396, the one that matters most:** after "Close it and make a new one" exactly the registration goes out that the person was asked about: the form as it was sent, kept with the value (and with the invitation code of H11, if there was one). While a request is out, the fields cannot be changed.
2. **397:** the first of the two buttons that is tapped counts; a tap on the other one of the same drawing does nothing.
3. **381:** the sign-out question does not open while the call's screen is shown, and a call that rings in the moment of the tap wins. The builder's test that keeps today's behaviour on purpose changes, in a commit that says why.
4. **373:** on Android the back button does what the first button does ("Stay signed in", "Go back", "Try again"), and on the "Please update" cover "Not now". Nowhere else does it change.
5. **371:** under a question or a cover, the box of a failed block or report and the card of a request are out of a screen reader's reach and take no tap; they come back afterwards as they were.
6. **372:** the question is not built anew when the screen beneath changes: a fixed key in every branch.
7. **374, 382, 398:** the missing tests, each red with the reviewer's fault. An own cache folder for each fault.
8. **399:** one comment before `register`.

About 200 lines; past 300 stop with the cut. App only. The checks, the rules for commands and the way to finish are those of `T-051/h11-h12b-brief.md`. Text `data/pr-t048-s5c-body.md`.

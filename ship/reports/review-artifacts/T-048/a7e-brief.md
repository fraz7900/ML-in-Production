# T-048 A7e: our own tests draw the app with the real React

**Why:** our app tests use a stand-in for React that forgives what the real one does not. A7b1 passed 3,574 of them and would have shown a blank app as soon as a chat was opened (an effect that returned `true`; found by A7d's builder with the reviewer's harness). Four reviews have built such a harness anew; now it becomes ours. Tests only: no product code, except a repair of what the new tests find (tell me first).

**Branch:** `agent/T-048-a7e-real-react` from `eea56886` (A7c). When A7d is pushed I tell you its head; merge it then, plainly.

1. A small mount helper in the tests' folder, from the reviewer's `ship/reports/review-artifacts/T-048/astra-a6d/mount.ts` and `world.ts` (main checkout): the real `react` with `react-reconciler`, plain objects instead of native parts, a simulated server, sockets and clock, no network. An error in drawing, in an effect or in a clean-up makes the test red with its message; so does a warning of React that points to a mistake (a key, an update after the end).
2. **A walk through the whole app** with it, from the app's own root: registering (with a code, with a used one), profile, discovery, a request sent, taken and refused, the chat with sending, the report form opened, closed and sent, blocking, the settings, sign-out, deleting; then the covers: suspended, "please update", an ended sign-in, the socket lost and back, away and return. Each screen is drawn, changed, drawn again and taken away. The list of screens comes from the folder, so that a new screen without a walk is red.
3. **Proof:** the crash of A7b1 (`ReportPanel.tsx`, the effect with `onOpenChange`) is red at `eea56886` and green with A7d; five faults of your own of that kind (a clean-up that is no function, a hook behind a condition, a set state after the end, a missing key, a throw in an effect), each red.
4. The present stand-in stays for the other tests; say in one line where it still forgives something that React does not.

`react-reconciler` is in the lockfile only because another package needs it. Look which version, whether importing it in tests needs an entry in `package.json`, and TELL ME before you change `package.json` or the lockfile. No new package is downloaded.
At most 400 lines; past 480 stop with the cut. The whole walk stays below 30 seconds with 4 workers. Checks, commands and the way to finish as in `T-048/a6-fix-brief.md`; edits only with the edit tool. Text `data/pr-t048-a7e-body.md`.

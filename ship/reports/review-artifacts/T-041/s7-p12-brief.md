# T-041 S7: the joining of everything, and P12 (two app runtimes against the real server)

## 1. The joined trunk
Branch `agent/T-041-practice-trunk` from your P4e `ba3b82bb`; ordinary merges, one after the other, nothing else in them: `6edba0a5` (P10b: screens, time, microphone, report and block), `45b495f5` (P8c: the switch in Settings, 2417, and **the whole server part** `10c9219c`). A fix pass P7c (Android speech; `agent/T-041-s7-p7c-fixes`) is being built and is merged when I send its head.

- A conflict is resolved so that both sides' promises hold; name each in the text with one sentence. Anything that needs a new decision: stop and show me.
- What only the joining makes visible: `SignedInApp` passes `practice.own` to `SettingsHome`; the doors have `microphone`, `requestsOn`, `askedAgain`, `dismiss`; the two machines hear each other. One test for each that no slice could have.
- Then all tests of the app once, the shared package, typecheck, lint, `check.sh`. Push, send me the head in one line, go on.

## 2. P12 (branch `agent/T-041-s7-p12-real-server` on top, about 250 lines)
**Read:** the plan `t041-s7-screens-design.md` 6 row P12, 6.1 row P12; `scripts/e2e-practice-call.ts`, `scripts/e2e-consent-call.ts` (how the scripts start a backend with its own database); `pr-t041-s6d2-body.md`; the app's `api/client`, `events/`, `session/`.

Two real app runtimes (both sides, call controller, sockets; the media port as a stand-in, no screen) in one script against a real backend with its own `yaarian_e2e_*` database, practice switched on only there:
1. ask, yes, both joined (the stand-in reports the join with the real token accepted by the server's rules), hang-up;
2. "not now"; a request that nobody answers (short life by the setting) and its text; a held one (switch "practice requests" off): the asker's side reads the same as for no answer;
3. a block while the request is open, and one during the call; a cancel against a yes at the same moment, 20 times: never two calls, never a call that nobody ends, both free afterwards;
4. both sockets cut in the middle of asking and of saying yes: the yes is found by reading, within the 30 seconds;
5. sign-out while waiting; the own state and the switch through the real routes.
It belongs to `npm run test:e2e` if it stays under about 60 seconds; otherwise tell me. If it finds a real fault between app and server: stop, show me both sides; do not adapt the test.

README of the app: one short section, how the parts fit together, and what must be true before the switch goes on (point to the backend's list).
About 250 lines, past 350 tell me. Checks, commands (no heredoc, no `sed`, short single steps), texts (`data/pr-t041-practice-trunk-body.md`, `-s7-p12-body.md`) and finish as before. No container is started or changed. The repository is public: no personal or device details in commits and texts.

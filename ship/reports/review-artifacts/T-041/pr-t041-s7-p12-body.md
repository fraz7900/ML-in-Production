## T-041 S7 P12: two app runtimes against the real server

On top of the joined practice trunk (`agent/T-041-practice-trunk`, 05c11521).

### What it is

- `scripts/e2e-practice-app.ts` starts a backend with its own database, registers four accounts, switches practice calls on there, runs the app side and then checks that no call is left live.
- `apps/mobile/e2e/practice.e2e.ts`: each "phone" is the app's own client, event socket, call controller and practice object. The media port is a stand-in that asks for the real room token; no screen is drawn. `PRACTICE_SCREENS_ENABLED` is true only inside this run.
- Part of `npm run test:e2e`; the app side takes about 36 s.
- `apps/mobile/README.md`: how the parts fit, and what must hold before the switch goes on.

### What it shows

1. Ask, yes, both join, hang-up.
2. "Not now", no answer, and "requests off" give the asker the same text: "No practice call this time. <name> may be busy." With the switch off no card appears.
3. A block while the request is open, and one during the call.
4. Cancel against yes, 20 rounds: both outcomes occur (13/7 and 11/9 in two runs), never a call that nobody ends, and both are free afterwards.
5. Both sockets cut while asking and saying yes: both in the call after about 5 s.
6. Sign-out while waiting cancels the request and removes the card.

No fault between app and server was found.

### Limits of this check

- The server limits requests per account and minute, so the run deletes its own `yaarian_e2e_*:limit:*` Redis keys before each scenario and race round.
- The run's backend has a 10 s request life and raised daily limits of practice requests.
- The app's own limit of creates is kept: the race starts a new app session every five rounds.
- No media is sent here (the LiveKit hearing check is `scripts/e2e-practice-call.ts`), no screen and no phone.

### Checks

- `npm run typecheck`, `npm run lint`, `npm run test:e2e`: pass.
- App tests: 3061 passed, 10 todo, 1 failed in the full run: `phone-call-test.test.ts passes via tsx --test`, the known flake, not touched here; it passes alone.
- `bash scripts/check.sh`: exit 0.
- Planted fault (the asker no longer ends an accepted call it cancels): the race test and two after it fail.
- No dependency added. `ioredis` and `babel-preset-expo` are already installed in the workspace.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

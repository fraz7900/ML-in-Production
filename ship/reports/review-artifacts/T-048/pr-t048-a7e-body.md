# T-048 A7e: our own tests draw the app with the real React

## What a person notices
Nothing. This is tests only; no product code changes. It builds on A7d (`ff150c47`, merged plainly).

## Why
A7b1 passed every app test and would have shown a blank app as soon as a chat was opened: an effect returned `false`, and the real React called it as a clean-up. The stand-in in our tests did not.

## What is new
- `test-support/realApp/mount.ts`: the real `react` with `react-reconciler`, nothing native drawn. An error in drawing, in an effect or in a clean-up, and every `console.error` or `console.warn`, makes the test red with its message.
- `test-support/realApp/world.ts`: a small server, the event socket, the phone's store, front and back. No network.
- `__tests__/walk.test.ts`: from the app's own root:
  - registering (existing account, used code, good code), profile, discovery with "Show more", a request sent, taken and refused;
  - the chat with sending, the report form opened, closed and sent, blocking;
  - settings, sign-out, deleting;
  - suspended, ended sign-in, "please update", socket lost and back, away and return, a chat that is gone;
  - the screen for an unreadable storage, with both of its buttons.
- The list of screens comes from `src/screens`: a component there that the walk never draws makes it red. `ConsentToggle` and `SettingsScreen` are listed as parked, because the app mounts neither.
- A timer still waiting after the app is taken away makes the test red (see fault 3).

## Proof
Red on the A7b1 crash: at `e7ed842e` (`eea56886` plus the first version of the walk) 3 walk tests fail with "useEffect must not return anything besides a function ... You returned: false" and "destroy is not a function"; the other 3,660 app tests pass there. Green with A7d.

Planted faults, each with its own cache folder, each removed afterwards:

| # | Fault | Result |
|---|---|---|
| 1 | an effect returns a string (`DeleteScreen`) | red |
| 2 | a hook behind a condition (`SuspendedScreen`) | red |
| 3 | a state set after the end, from an uncleared timer (`DeleteScreen`) | **green at first**, red with the timer check |
| 4 | a missing key (`FriendsScreen`) | red |
| 5 | a throw in an effect (`UpdateCover`) | red |
| 6 | a new component in `src/screens` that nobody walks | red |

Faults 1 to 5 ran before "Show more", the storage test and the line trimming were added; fault 6 ran after.

## Results (head `15253178`)
- App suite, 4 workers: 240 suites, 3,673 passed, 10 todo, 17 s. The walk alone takes about 1.2 s.
- `npm run typecheck`, `npm run lint`: clean.
- `bash scripts/check.sh`: 83 passed, 1 skipped.

## `react-reconciler`
Version 0.34.0, marked `dev` in the lockfile, there only through `jest-expo` 58.0.17 and `test-renderer` 1.3.0, hoisted to the root. Importing it needs no `package.json` entry, so this PR adds no package and changes neither `package.json` nor the lockfile. If `jest-expo` drops it, these tests fail loudly.

## Limits
- The walk runs on the root `react` 19.3.1, not the app's pinned 19.3.0: React Native and the reconciler already hold the root copy, and two copies break hooks. The lockfile has both.
- React 19 says nothing about a state set after the end. Only the usual cause, a timer left waiting, is caught; a late answer of a request is not.
- The present stand-in (`reactShim`, now stricter from A7d) still forgives a hook behind a condition, because it hands slots out by position, and it cannot see a missing key, because it draws no children.
- Not walked: the practice card and its report panel (switched off), and the call screens. The practice card needs the switch mocked on, a fake native call layer and its own server routes, which does not fit under the line limit.

## Size
480 lines, all tests: over the 400 aimed for, at the 480 stop.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

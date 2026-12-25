# A7b at f6128ce2

Run from projects/yaarian/apps/mobile with the shared package built. Paths assume this folder is data/astra-a7b at the worktree root. The harness comes from T-052/e9d-opus-r3, including the prior points cases. No app source mutations. Jest Expo and the real reconciler drive AppRoot. Fetch, sockets, storage and the OS are doubles. Failing expectations capture findings.

    timeout 90 ../../node_modules/.bin/jest --config ../../../../data/astra-a7b/jest.config.js --runInBand --runTestsByPath ../../../../data/astra-a7b/edge.test.ts
    timeout 90 ../../node_modules/.bin/jest --config ../../../../data/astra-a7b/jest.config.js --runInBand --runTestsByPath ../../../../data/astra-a7b/peer.test.ts
    timeout 90 ../../node_modules/.bin/jest --config ../../../../data/astra-a7b/jest.config.js --runInBand --runTestsByPath ../../../../data/astra-a7b/points.test.ts
    timeout 90 ../../node_modules/.bin/jest --config ../../../../data/astra-a7b/jest.config.js --runInBand --runTestsByPath ../../../../data/astra-a7b/arrows.test.ts

Use edge2.log, peer2.log, points.log and socket.log for the final probes. Earlier logs are exploratory. The final peer case checks that a valid late frame reached the old bus and did not cross to the new bus. No native push handler was found. Keep the test doubles out of production.

## Controller and screen transitions

    signed in, no wish -> open question -> guarded confirmation -> sending #1
    sending -> other own 401 -> remember refusal and hold, still sending
    #1 uncertain + held -> sending #2 with same key, no unknown between
    #1 uncertain without hold, or #2 uncertain even with hold -> unknown
    either request -> own 401 -> signed out, no claim of deletion
    either request -> parsed 200 -> close scope -> signing out -> clear -> dated success
    clear rejects -> failed cleanup -> Try again -> clear only
    clear pending -> spinner, no local deadline (253)
    unknown -> retry or later own 401 -> sending #1
    unknown -> Not now/back -> no wish, sign out if refused
    unknown -> active or renewal requested >=30 s after latest give-up, same era -> no wish
    unknown -> earlier reading, barred status, timeout or no new check -> unknown
    unknown -> call on top -> aside -> signed-in banner OR missing warning when barred (271)
    app killed -> no saved wish -> ordinary restore, dead sign-in only learns it ended

Uncertain includes 429, 503, malformed answers, foreign 401 and the 10 s timeout. A fresh 429 says only this request changed nothing. The 30 s threshold never schedules a check. A different phone has a different sign-in. A stale local view can survive offline until a server response. Only the deleting sign-in has the 24 h retry guarantee. A second person with an unlocked signed-in phone gets the same flow. There is no separate proof of identity at confirmation.

## Verification

Focused Jest run passed 564 tests in 11 suites. Mobile tsc and eslint on App.tsx, src, changed test suites and reactShim passed. Full Jest run passed 225 of 230 suites, 3542 tests passed, 19 failed and 10 todo. Phone cleanup and phone call scripts hit IPC EPERM, release bundle hit spawnSync EPERM, phoneTestLiveKit returned 1, generatedConfig received empty JSON input. No test timed out. No native build, physical screen, assistive service, database, live delivery, device backup, erasure job or repo-wide check. The app diff from 1c13d761 to f6128ce2 is tests only.

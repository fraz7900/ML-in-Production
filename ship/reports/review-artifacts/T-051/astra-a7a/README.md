# A7a Astra review

Use data/astra-a7a at the root of the reviewer worktree. The two test files adapt the AppRoot fixtures from T-051/h11b-opus-r2 with mount.ts and world.ts. Only server replies, timing and environment inputs are simulated. No source faults were planted. Copy the four JSON files and the .ts and .js files with this note. Neither cache directory is needed.

The worktree could not switch due to a read-only git index. git diff f6128ce2 showed only two deletion test file differences under apps/mobile and packages/shared, no production differences. Server source inspected at f6128ce2 via git. Read individual slice diffs. File line numbers refer to the slice head for app findings.

From projects/yaarian after npm run build:shared

    timeout 90 node_modules/.bin/jest --config ../../data/astra-a7a/jest.config.js --runInBand --testPathPatterns=astra-a7a

18 cases with 10 red and 8 green. For only the six red MAJOR rows append --testNamePattern='236|246'. A 204 or 500 report reply under the cover triggers an iOS announcement. Four non-403 statuses cause the invitation prompt. The other red rows are the two old action errors, the retained lifted notice and the second owner's unsolicited load. Green controls include simulated cache reuse, future catalog rejection, waiting for a first profile, an unmasked background field, a lost reply, Android Back cases and a report retry and decline. A green observation of a limitation does not assert that it is desirable.

From projects/yaarian/apps/mobile

    timeout 300 ../../node_modules/.bin/jest --runInBand --cacheDirectory=../../../../data/astra-a7a/suite-cache --silent --noStackTrace pleaseUpdate invitationCode s5cPoints h11bPoints existingAccount signOutQuestion

166 passed. Wider Jest run with four workers had 225 passing suites and 5 failing. All five failed again in a serial --onlyFailures run. releaseBundle had spawnSync EPERM, phoneCallTest and phoneTestCleanup had tsx pipe listen EPERM, phoneTestLiveKit had subprocess exit 1, generatedConfig had incomplete JSON. No permissions requested. No real device, live backend, network proxy, OS screenshot, crash dump, database or end-to-end test. No tracked edits.

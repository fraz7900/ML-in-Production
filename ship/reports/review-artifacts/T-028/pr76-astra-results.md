# PR #76 Astra review

Reviewed df351625f1e3a4fafd9c68dd13bc5dd8d6cfecde...6bc5e81d1fdc14c3ae60d5c4bae5a0e29748c921 against D-099 and D-103. PASS.

From projects/yaarian, npm ci --ignore-scripts, npm run typecheck, npm run lint and YAARIAN_DB_TESTS=1 npm run test:m1 succeeded. Shared 229 passed, backend 111 passed, mobile 250 passed with 15 existing TODOs. The lockfile and manifests are unchanged. The diff adds 26 test lines and changes only the API client in production.

Run pr76-astra-replay.sh with bash from the worktree root after the locked install and shared build. Keep the adjacent pr76-astra-consumers.test.ts alongside the script. It extracts the two mobile snapshots into ignored scratch, using the unchanged shared package and dependencies. Clean review scratch with agent-scratch-clean data/t028-pr76 afterwards.

- 31d0f4a had 19 passes and two failures. Both versioned reply cases rejected with invalid_response.
- 6bc5e81 passed all 21 API client tests unchanged.
- Three independent probes passed. The writer sent only receiveCalls and quietHours, including after a patch spread the full GET result. Saving, resyncing and disabling quiet hours worked with either reply shape. The stored window did not contain a revision. Invalid replies, frames and PUT inputs were rejected.
- Both settings event shapes reached an EventBus test subscriber via parseServerFrame. At this head SignedInApp still mounts SettingsHome and has no active settings listener. Applying events in revision order belongs to the later mobile slice.

# Map cross-check at fc7f8f26a

The comparison uses git show baab8c384:docs/project-map.md and git diff fc7f8f26a baab8c384. Only docs/project-map.md changed. No new legal, cost or tester details appear.

- #286 and #287 put the server removal and tests on main. app.ts registers safety/unfriend.ts. It marks the friendship, deletes consents and ends live calls of this pair. The shared friends.ts contract at 166 permits another request. The ledger for D-644 to D-646 still separates the work in #288 and #289.
- #246 and #265 added file storage and the sign-in queue. files/{store,receive,give}.ts use the listed modules. config.ts:161-164 refuses FILES=on with or without the limits. admission.ts:88,124 constructs and runs the queue from auth/sign-in-line.ts (D-614).
- #266 and #268–274 cover the erase command and tests. D-639 and backend README line 197 put a check and dry run before enabling all and before issuing codes.
- #188, #212, #214, #216, #219, #220 and #275 match the reported message, ChatScreen's SafetyPanel, staff/main.ts and staff/waiting.ts calling urgentWaiting.
- #276, #278, #280, #282–285 and infra/server/README.md agree on the local trials, components, external entry point, commands and alarm job. No remote deployment was attempted or independently inspected.

## F-T-051-1521

Compare map line 68 with infra/server/RUNBOOK.md line 218. Read the migration test in infra/server/yaarian.sh lines 204–250 and status lines 390–392. The stand-in case named "back past `yes`" (see controls.txt) takes version y back to a. The command has no input about which version ran ERASING=all. If y was that version and a predates it, the same result is possible despite the runbook prohibition. Add "Never go below the version that ran ERASING=all on this database, even if status offers it." The map is orientation and points to the runbook. This is a missing warning, with no change in behaviour.

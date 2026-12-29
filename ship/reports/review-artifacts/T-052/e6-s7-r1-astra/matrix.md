# S7 fault evidence

The fault names below identify the exact config entry, script invocation and output section in faults.log. See marks.txt for evaluation marks. Every row except profileOnly is a separate injected product fault. The older test results below were rerun with those exact faults unless indicated. No inference about the whole suite is based on the absence of a matching older test.

| Name | Change | S7 test and observation | Independent evidence |
|---|---|---|---|
| visible | WITH toggles receive_calls and a later UPDATE restores it | live call, red, forbidden: accounts.receive_calls | Positive watcher control |
| hidden | Two SELECT function calls commit the same toggle and restore | live call, green | Both statements affected 12 rows, no separate guard found |
| split | Clear the opener in a separate commit before the stamp | live call, green | chat-step.test.ts failed, expected null to be learn_together |
| profileOnly | Save profile before deletion with no request | invitation case, red, forbidden: accounts.used, no to reached | Valid setup with clean job. profile-step.test.ts requires reached |
| line | Advance an extra half-hour | live call, red, forbidden: erase_line.line | |
| expiry | Clean invitations 12 h after expiry | invitation case, red, gone too early or must stay: invitations | |
| hash | Keep receipt hashes for 36 h | invitation case, green | auth/small-clean.test.ts failed, expected +0 to be 1 |
| evidence | Replace the copied text during chat erasure | seed 1, red, forbidden: reports.evidence_text | |
| room | Delete participants even if there are no eligible calls | seed 1, green | See participant.log for the same mutation with the fixture populated |
| go | Clear report evidence during go-on --yes | seed 1, green | Six reports changed, no separate guard found |
| temporary | Commit ON and OFF for removed pairs and return 404 | seed 1, green | f7-story.test.ts case 8 failed, PUT changed pair data |
| endings | Change caller cancellation to decline | seed 1, green | calls-end-twin.test.ts failed twice, expected call.declined to deeply equal call.cancelled |
| ids | Duplicate accepted request IDs only with a closed recipient | worlds, green | Six duplicate responses with three originally distinct IDs. friend-request-end.test.ts green |

Additional controls run from the worktree root under the same lock after faults.sh and before cleanup.sh.

```
flock -w 7000 /tmp/yaarian-tests-a.lock bash data/t052-s7-a/question.sh
flock -w 7000 /tmp/yaarian-tests-a.lock bash data/t052-s7-a/participant.sh
```

question.sh first observes seed 1 without product faults, then exercises split with a question, then repeats hash with seed 1. participant.sh uses room with one token request before the cleanup becomes stuck and runs the existing call-step control. Check question.txt and participants.txt for the fixture marks.


# S7 fix pass 1: finding, repair, fault that turns red, what speaks

Logs beside this file: before.log (the old files), after-o.log and after-a.log (the repaired ones), after-hour-2.log.
`o:` = Opus faults, `a:` = Astra faults. Every one of them was green on the old files, except where "was" says otherwise.

| Point / finding | Repair | Fault | Message |
| --- | --- | --- | --- |
| 1 / 2101 | every statement outside a transaction is looked at, SELECT too | a:hidden | forbidden: accounts.receive_calls |
| 2, 14 / 2102 | the model expects `used` to rise at profile erasure and asks exactly | a:profileOnly (was red on a correct job) | green now; o:5: used was not raised, expected 'no' to be 'reached' |
| 3 / 2103 | hash and code gone at the first clean after 24 h | a:hash | still there after its end: account_erasures, the sign-in hash |
| 3 | the same | a:expiry (was red) | gone too early or must stay: invitations |
| 4 / opener | opener and chat_erased_at in one commit, every field empty | a:split | forbidden: friendships.opener_asked_by |
| 4, 16 / o:20 | a pair opened by a question, asserted | o:20 | forbidden: friendships.chat_erased_at |
| 6 / 2105 | compared after each attempted write | a:temporary | something new between two after their end: PUT .../call-consent |
| 7 / 2106 | ended calls have participants | a:room | gone too early or must stay: call_participants |
| 8 / 2107 | each fixed call is made and ends as meant | a:endings | the call did not end as meant: expected 'declined' to be 'cancelled' |
| 9 / 2100 | C and F kept for the clock case, its steps asserted | (seed 18004, see the report) | |
| 10 / 2108 | go-on under the watcher, report copies compared | a:go | more than the line changed |
| 10 | the same | a:evidence (was red) | forbidden: reports.evidence_text |
| 11 / 2111 | call routes tried after erasure, sent routes counted per phase | (control a:visible) | forbidden: accounts.receive_calls |
| 12 / 2109 | ids one to one in the two worlds | a:ids | 6 answers differ between the worlds |
| 13 / 2110 | a valid call request body, no probe may be invalid_request | (no fault of its own) | |
| 15 / 2081, 2091 | suspended stories | o:1 | gone too early or must stay: messages |
| 15 | the same | o:2 | erase_late: said, or not said |
| 15 | the same | o:3 | not emptied by hour 72: friendships warmed_up_at |
| 15 | the same | o:6 | forbidden: accounts.install_hash |
| 15 | the same | o:18 | forbidden: accounts.profile_erased_at |
| 16 / 2082 | content is there first | o:4, o:10, o:21 | erase_failed (the database refuses the commit) |
| 17 / 2083 | exact hour both right; 47 h and 383 h stay, 48.5 h and 384.5 h gone (cases) | one hour early (own, hour.config.mjs: line and database clock) | gone too early or must stay: messages (after-hour-2.log) |
| 17 / 2083 | the same | one hour late (own) | still there (after-hour-3.log) |
| 5 / 2112 | header names the times that do not move | none (a comment) | |
| 19 / 2088-2090 | both probe after a block; comment; late room story | o:4, o:5 | held room story red |
| 20 / 2085 | one look at hour 47 | o:14 | 1 answers differ between the worlds |
| 20 / 2086 | answer headers compared | o:15 | 70 answers differ between the worlds |
| 21 / 2084 | header line names the states held only by older tests | none | |

First matching row wins. Within each row choose caller before callee. Each accepted end stores ended. Friend metadata stays null. Practice cannot ring.
Cause | ring caller/callee | friend accepted | practice accepted reason / end_kind
Time over | expired + missed | ended | ended / time_up
Block | cancelled/declined | hangup | hangup / blocked
Account closed | cancelled/declined | hangup | hangup / hangup
Other inactive or no adult declaration (same priority as closed) | cancelled/declined | hangup | hangup / staff
Current restriction for kind | n/a | n/a | hangup / staff
Practice disabled or missing switch | unchanged | unchanged | ended / staff
Healthy, unrelated block, withdrawn consent, absent email/friendship, elapsed or wrong restriction | unchanged | unchanged | unchanged
Open or unknown | n/a | n/a | ordinary expiry ended / lost
Recompute after locking, including identity. Already terminal stays terminal without events.

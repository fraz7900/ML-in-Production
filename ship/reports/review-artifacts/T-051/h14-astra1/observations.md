# H14 reviewer A, 476c91ad7f0d78175ec5bea9e909e43da1164376

Reproduction for F-T-051-1472 and F-T-051-1474 in data/h14-review.
Run versions.py first to compile the isolated head under build/, then operations.py. Use the review brief's lock and permission procedure for each. Both use common.py and images.py. The second also uses operator_tools.py. Operations uses an isolated Compose set with the trial override, internal loopback alarm callbacks and synthetic accounts. The image copies the rebuilt backend onto t051-h9a, retaining the base image's revision label.

## F-T-051-1472

On a fresh set, the ordinary dry run exited 0. Moving only the database erase line to 96 hours ago yielded these excerpts.

    check 0 ... would_move_hours=48.0 due=0 late=0 old_hashes=0 waiting_for_clock=true oldest_hours=none
    erasing=off
    ...
    result=ok
    dry-run 1 status=erase_waits_for_clock reason=clock_ahead now=nothing
    after_go_on:
    due_chats=0 due_messages=0
    line=2026-12-27T03:51:16.345Z counted_to=2026-12-29T03:51:17.222Z waiting_for_clock=true
    erasing=off
    kind=requests rows=0
    kind=consents pairs=0 rows=0
    kind=calls calls=0 participants=0 held=0 waiting_for_room=0
    kind=profiles accounts=0
    kind=friendships rows=0 after_the_others=0
    kind=finished accounts=0 after_the_others=0

After changing the mode and recreating the server, the stated success signals appeared even though the clock check still prevented erasure.

    check 0 ... waiting_for_clock=true oldest_hours=none
    erasing=all
    ...
    result=ok
    look 1 ... erasing not ok, call_erasing not ok

## F-T-051-1474

One urgent report through the API. First without a reader configured, then with its target as the reader, then after opening by a reader outside that restriction.

    waiting 1 urgent_unopened=1 oldest_hours=0 about_reader=0 result=waiting
    look 1 ... urgent not ok, call_urgent not ok ...
    waiting 0 urgent_unopened=0 oldest_hours=none about_reader=1 result=ok
    look 1 ... urgent not ok, call_urgent not ok ...
    reader report still unopened
    waiting 0 urgent_unopened=0 oldest_hours=none about_reader=0 result=ok
    look 0 ... urgent ok, call_urgent ok ...
    opened, pending close

The middle and final waiting outputs both match the abbreviated success text in the guide. Only the last cleared the alarm.

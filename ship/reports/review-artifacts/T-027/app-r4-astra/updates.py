finding(481,"Failure test misses an already pending list",test,632,"mutations.py last two cases, extra4.test.ts 481","All 35 tests pass both >= instead of > and using the last answered number. Back can start a read which omits this friendship and answers after DELETE fails. Neither mutant requires a post-failure read to confirm removal.","Hold the read on Back, release it before the failure's own read and assert uncertainty until that newer answer.","open")
finding(482,"Late removal discards a later acceptance after leaving the profile",store,107,"second/apps/mobile/__tests__/extra4.test.ts 482: send again on this phone. Compare before/apps/mobile at 1ca328f4e.","After a removal times out and a short list shows the friend gone, send again on this phone. Read the new acceptance while friends reads are slow, leave the profile, receive the first DELETE 204, reopen before reads resolve. Success now forgets by account even though the accepted request is newer. Send appears and Block omits the chat-erasure warning. Both correct themselves on a good read. Green before, red now. Very rare, requires the first reply to lag behind re-friending, Back and reopening before good reads. Violates fix 345/365 (no offer while uncertain and Block warns) and fix2 383 (keep newer friendship memory). The unconditional forget required by fix3 434 creates this conflict. #288 alone loses the warning too. #289 has only test changes since merge.","Keep the identity or creation date of the acceptance with remembered membership. Forget the removed friendship even on a later reread, preserve a genuinely newer acceptance. Ask whether to accept this rare window.","open","regression","MAJOR")
out[0]["verdict"]="FAIL"
out[0]["summary"]="441/433 and recovery cases pass. 434/443 clears the old friend and the offer works with #289. But unconditional forgetting regresses the Block warning and duplicate offer for a newer accepted request on profile revisit (482)."
for f in out[0]["findings"]:
    if f["id"].endswith(("433","441")):
        f["evidence"]+=" The two 382 mutations (full list and missing markRemovalSaid) both fail their new tests."
    if f["id"].endswith("445"):
        f["evidence"]+=" Fixed cutoff 1 fails."
    if f["id"].endswith("446"):
        f["evidence"]+=" Disabling Send for any removal entry fails."
out[1]["findings"][0]["evidence"]+=" Both duplicate reads for a listed person and another refresh on unchanged acceptance fail 392."
for f in out[0]["findings"]:
    if f["id"].endswith("482"):
        f["evidence"]+=" Both first-head warning cases pass at ca78fb806 and fail at 59219163a. On the stack, restoring just canForgetFriend fixes all three replacement cases but brings back 434/443. See current.txt and priorGuard.txt."
    if f["id"].endswith("481"):
        f["evidence"]+=" Both mutants fail the new pending-read probe in equal.txt and answered.txt."
    if f["id"].endswith(("434","443")):
        f["decision"]="Memory fix verified. Actual offer requires the stacked profile work. Preserve this test when addressing 482."
out[1]["summary"]+=" Q5 closing a still-mounted scope starts reads both before and after this pass."

"""Combine original IDs and cause tags with round-two evidence."""
from pathlib import Path
import json

here = Path(__file__).resolve().parent
prior = Path("/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-027")
reviews = [json.loads((prior/f"server-r1-{name}/result.json").read_text()) for name in ("opus","astra")]
heads = ["649f6cb54eabec88f193b2a35138c8ce2e872975","3b2861dbb3f5b82187e77d057f133a0688cca994"]
notes = {
301:(184,"Only K is removed on day 1. D is removed after all earlier writes on day 30, immediately before the blocks. D/G and C/K occupy two v3 slots per batch.","src/safety/erase/s7-worlds.test.ts"),
302:(70,"Both ends of the window are calculated from the same statement_timestamp(). U1 passed.","src/safety/unfriend.test.ts"),
303:(52,"The no-op still exits on the preliminary read. README line 277 states that the response time may differ, as directed.","README.md:277"),
304:(47,"The handler refuses parsed bodies before viewer(). U3 verifies 400 and intact state.","src/safety/unfriend.test.ts"),
305:(36,"The row names DELETE and endLiveCall. The route supplies hangup and the remover as actor.","docs/finish-on-ineligibility.md:36"),
306:(1,"The header now explicitly excludes discovery and profile alongside requests and live-call termination.","src/safety/unfriend-privacy.test.ts"),
321:(47,"The new first-line check rejects the four U3 bodies. The status, consents, friendship and call assertions passed.","src/safety/unfriend.test.ts"),
322:(79,"U5 now checks three sockets per peer, requires a single friend.request.received per socket and terminates them in afterEach.","src/safety/unfriend-privacy.test.ts"),
323:(69,"All six races require one committed insert with the exact call ID and both call.ended events with that ID.","src/safety/unfriend-races.test.ts"),
324:(156,"An AFTER trigger records the null to timestamp transition. Both 204s, the observed wait and disappearance of the row are checked.","src/safety/erase/last-step.test.ts"),
325:(372,"The journal compares the two complete rows with removed_at reset and requires 204.","src/safety/erase/test-s7-world.ts"),
326:(36,"X, Y, F, C and M are assigned before generic normalization. The comparison includes v2 and v3 OFF and all four old-call actions.","src/safety/unfriend-privacy.test.ts"),
327:(277,"README now qualifies successful removal with confirmed commit, distinguishes a lost reply, and covers retry and pending cleanup.","README.md:277")
}
notes.update({
301:(184,"The immediate ring fault produced five differences. With the 48-hour delay, D gave 409 suspended against 404 on days 3, 15, 17 and 27. K is appended after C, with two v3 slots per batch.","prepare.py and erase/late-s7-worlds.test.ts"),
302:(70,"Repeated the INSERT 200 times per version. The double clock failed 15 times. The statement timestamp failed zero times.","flaky-insert.test.ts"),
303:(52,"The initial lookup still skips the transaction for a block. The README now acknowledges unequal times. A closed or suspended peer still allowed removal. The fix brief accepts this distinction.","commit.test.ts and README.md:277"),
304:(47,"Nested keys, arrays, numbers, a JSON string and plain text were refused before removal. Both consents and the live call survived each attempt.","independent.test.ts"),
305:(36,"The table matches safety/unfriend.ts and calls/end.ts for a still-live call. Expiry is checked first. U1 and U2 passed for both roles.","src/safety/unfriend.test.ts"),
306:(1,"P6 observed profile 404 and absent from discovery after block, 200 and present after removal. The new header explicitly excludes these and the request path.","probes.test.ts"),
321:(47,"U3 failed without the guard. Parsed bodies gave 400 invalid_request, empty or malformed JSON 400 bad_request, empty text 400 invalid_request and unsupported media 415 bad_request. Each retained the row, both consents and accepted call. No body or content type gave 204 and ended the call.","independent.test.ts and nobody.test.ts"),
322:(79,"An extra v3 consent.updated after removal failed the per-version frame comparison. The ordinary request control reaches all six sockets. afterEach closes even on assertion failure.","echo.test.ts and trace.test.ts"),
323:(69,"Skipping cleanup only while a second transaction waited gave an empty list instead of the exact call ID in all six races. Event comparisons include the ID for each recipient.","lost.test.ts and independent.test.ts"),
324:(156,"The bare-row no-op failed in the action-first order. Both orders keep the observed wait, 204 and deletion. The trigger records one transition versus zero. Rollback, duplicate, conflict and cleanup probes passed.","erase/bare.test.ts and independent.test.ts"),
325:(372,"A trigger also moving since by an hour failed the S7 journal check. It compares every other column and requires 204.","erase/drift.test.ts"),
326:(36,"Swapping X and Y in the removal GET alone failed. Known fixture IDs are replaced individually before generic labels. OFF v2/v3 and all four actions are included.","swap.test.ts and trace.test.ts"),
327:(277,"Simulated lost acknowledgement gave 500 with removal and pending cleanup committed. A post-commit error gave 204. Repeat was safe in both cases. No-op 204 is described separately.","commit.test.ts")
})
notes[301]=(184,notes[301][1]+" The delayed chat GET gave eight differences on the same four days.","prepare.py and chat-read.py")
summaries=[
    "PASS. Eight fixes verified and 303 accepted as directed. The delayed ring and chat faults are caught. A separate loss of block coverage predates the fix commits (411), so it does not gate round two.",
    "FAIL. All four round-one findings are fixed. The expanded U5 now passes a common wrong consent response that failed the original test (412). All three unmodified files passed on three runs. No production mismatch observed."
]
slices=[]
for i,head in enumerate(heads):
    result = dict(reviews[1]["slices"][i],head=head,summary=summaries[i],verdict="PASS",findings=[])
    for review in reviews:
        for original in review["slices"][i]["findings"]:
            n=int(original["id"][-3:])
            line,note,test=notes[n]
            tag=original["evidence"].split("]")[0]+"] "
            result["findings"].append(dict(original,line=line,status="accepted" if n==303 else "fixed",evidence=tag+note,test=test,
                decision="Keep documented timing difference as directed by round-two brief." if n==303 else "Close this finding."))
    for finding in result["findings"]:
        if finding["test"].endswith(".test.ts") and not finding["test"].startswith("src/"):
            finding["test"]="src/safety/"+finding["test"].replace(" and "," and src/safety/")
    if i==0:
        result["findings"].append({
            "id":"F-T-027-411","severity":"MAJOR","class":"pre-existing","status":"open",
            "file":"projects/yaarian/services/backend/src/safety/erase/test-s7-world.ts","line":391,
            "title":"DELETE before block removes the closed friend's unmarked row from the block probe",
            "evidence":"[ordinary mistake] The fix brief requires preserving all main checks. A trigger on blocks changed one message only for an unmarked friendship with a closed target. The bcc3633a8 helper failed on messages UPDATE outside blocks. Both 39a2ade2e and 649f6cb54 passed because DELETE had marked the row before the block. This is a pre-existing coverage gap within the round-two scope, with no observed application write.",
            "test":"data/unfriend-review2/comparison.py and projects/yaarian/services/backend/src/safety/erase/block-order.test.ts in that scratch folder",
            "decision":"Track separately. Keep a closed pair where block is the first action and another for DELETE, each with the journal enabled."
        })
    else:
        result["verdict"]="FAIL"
        result["findings"].append({
            "id":"F-T-027-412","severity":"MAJOR","class":"regression","status":"open",
            "file":"projects/yaarian/services/backend/src/safety/unfriend-privacy.test.ts","line":57,
            "title":"Additional OFF and cancel replies mask incorrect consent responses in U5",
            "evidence":"[ordinary mistake] PROJECT.md Reviews and docs/review-protocol.md section 4 forbid weakening existing tests. The shared Unfriend contract requires 404 not_found on old consent reads. I made a valid v1 consent GET return 200 with an all-false state after either act. U5 at 49bd974f5 failed with 11 below 12. At 3b2861dbb it passed. The two new OFFs and cancel supply three 404s toward the unchanged minimum of 12 at line 109. The same regression appeared with a malformed v1 ON on both sides. A shared change to up to three responses can now go unnoticed. One-sided differences still fail. The clean app gave the correct 404s.",
            "test":"data/unfriend-review2/u5-route.py and scratch src/safety/prior-valid.test.ts versus current-valid.test.ts. Commands in data/unfriend-review2/review.md.",
            "decision":"Refer to the human for a narrow test-only correction. Check the 14 friendship-related replies individually for 404 not_found, separately from cancel and the other call actions. Keep the full cross-world comparison."
        })
    slices.append(result)
(here/"result.json").write_text(json.dumps(dict(slices=slices),indent=2)+"\n")


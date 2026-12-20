# PR 79 delta review at 173f968

References are to apps/mobile/docs/call-lifecycle.md at 173f968 and projects/yaarian/docs/accept-marker-design.md at 2088326 (PR 77). The design contains no controller to execute. These are design traces for the Phase 2 fake API and clock. Rerun p1-astra-probes.cjs and p1-r2-astra-probes.cjs from the repo root with Node 24 and T015_DEPS pointing at a scratch copy of projects/yaarian installed with npm ci --ignore-scripts. The first reproduced p1-astra-results.txt exactly. The second reuses the same synthetic transports with a model guard and its mutation on livekit-client 2.26.3.

    106 guarded=true WSS=1 validation refused=1 underlying token fetch=false
    106 guarded=false WSS=1 validation refused=0 underlying token fetch=true

## Round 1 replay

- 101–102. Give both sessions the identical unmarked success from probe 101. At 66–75 the gate is off by default. Even with the gate on, neither may join. Retire the loser, then deliver its reply. Lines 97–109 require proof before end, preventing probe 102. A proven abandoned response permits one end only while the session remains open.
- 103. Feed the accepted caller GET then 503 from probe 103 at t=0. Make ready at t=0.5 s. Lines 190–200 permit 200 at t=1 s and one connect. Persistent immediate 503 yields attempts at 0,1,3,7 s only. Retire during delay and no retry is authorized.
- 104–105. Retire before the permission promise settles. Lines 217–235 prohibit the combined dispatch observed by 104 and withhold unproved capture. Freeze the handler before stop A. Lines 246–260 prevent B start until applied stop acknowledgment. Neither is hardware evidence.
- 106. See paired SDK results above. Phase 2 still needs the real adapter, logs, region bearer and delayed fallback checks at 283–289,311.
- 107. Remove accepting expiry, second stop or room connectivity independently. Lines 300,304–305 inspect state before Close, count calls across settlement and vary room alone.
- 108. Hold an old ringing GET across 503. Lines 170–186 invalidate it and dispatch a fresh GET even if abort is ignored.
- 109. Resolve create at 10 s before the timer. Lines 136–156 expire first. At 9 s terminal wins and overflow requires a read. Lines 240–242 protect transfer.
- 110. Hold same-peer Block at each surface. Lines 118–132 require teardown before dispatch. Close scope before a pending success and assert zero new dispatches.

## F-T-015-201 — accept conflict precedes the first read

1. Enable the rollout, use the marked view, deliver the same 60 s ring to two sessions and tap Accept on each at t=0. Keep both sockets open and drop the accepted event. No foreground triggers.
2. Commit session A first. At t=100 ms return 409 conflict to B, as required by PR 77 lines 99–101. Stub B's GET with matching accepted and acceptedByThisSession=false. A is still live.
3. At line 49 B has no accepted reply, terminal evidence or ambiguous failure. The definitive failure transition tears down, aborting the first poll due at 2 s (90–92,161–165). Lines 99–101 cover only cancel/decline correction. Lines 170–180 do not schedule a read on accept conflict. Thus B never reads the false marker. The identical legacy 200 in test 298 does not exercise this path.
4. Repeat with a cancelled call returning conflict and a terminal GET instead. The status alone cannot choose the right reason in both cases. Require a fresh guarded GET on accept conflict before classification (PR 77 lines 138–141), answeredElsewhere in the first case (tasks/T-015.md lines 38–39), terminal in the second, zero token, mic, end or accept replay in both.

## F-T-015-202 — consumed versus abandoned intent

Hold a successful accept POST. Deliver a matching positive poll at 2 s, let joining advance to active, then release the same positive POST. Generation changed at 84, so the POST is stale. Applying 105–108 to every retired operation could send the first end against the live call. The abandoned example at 300 suggests the narrower reading. Require a consumed intent to ignore duplicate confirmation, one join and zero end, versus one end if Close abandoned the intent before either proof. See PR 77 lines 132–134,151–154.

## F-T-015-203 — contract order

Compare lines 18–21 with PR 77 lines 249–254 and D-106. Following the listed sequence immediately after #70 would skip #76 and the T-028 1c shared slice before Contract A. Include those predecessors or explicitly defer to PR 77's sequence.

## F-T-015-204 — migration view

Use PR 77 lines 261–273 as a fake server. Return accepted with the field absent unless Call-View: 2 is present, then return true for the winning callee. Send accept and recovery GET using the current pinned header set (apps/mobile/src/api/client.ts lines 92–106) plus the documented cancellation change. Both get the old projection even with the new parser. Lines 66–75 fail closed. Make the capability explicit in rollout verification and test both requests before enabling Accept.

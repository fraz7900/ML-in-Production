import sys
src = open(sys.argv[1]).read()
m = sys.argv[2]
def rep(a, b):
    global src
    assert src.count(a) == 1, (m, a[:60], src.count(a))
    src = src.replace(a, b)
if m == "M1":
    rep("expireCall(db, services, deliver, previous, now)", "expireCall(db, services, deliver, previous, await dbNow(db))")
elif m == "M2":
    rep("me: string, previousId?: string) {", "me: string, previousId?: string, stale?: Map<string, Account>) {")
    rep("    areFriends, warmedUp, callerDeclaredAdult, calleeDeclaredAdult, eitherSuspended, calleeReceivesCalls, mutualConsent,\n    blockedEitherWay",
        "    areFriends, warmedUp, callerDeclaredAdult, calleeDeclaredAdult, eitherSuspended, mutualConsent,\n    calleeReceivesCalls: stale ? [...stale.values()].find((x) => x.id !== me)!.receive_calls : calleeReceivesCalls,\n    blockedEitherWay")
    rep("decideRing(db, services, friendshipId, me, previous?.id);", "decideRing(db, services, friendshipId, me, previous?.id, await readAccounts(db, me, callee));")
elif m == "M3":
    rep("      const { now, acceptedAt, generation } = await decideRing(db, services, friendshipId, me, previous?.id);\n",
        "      if (probe && !(previous && probeMatches(probe, previous.id, previous.accepted_at?.getTime() ?? null, probe.generation))) {\n        throw new HttpError(409, \"conflict\", true);\n      }\n      const { now, acceptedAt, generation } = await decideRing(db, services, friendshipId, me, previous?.id);\n")
open(sys.argv[1], "w").write(src)

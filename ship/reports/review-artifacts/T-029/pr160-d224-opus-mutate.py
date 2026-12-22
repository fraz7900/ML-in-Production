"""Apply one named mutant to the scratch backend copy (argv[1] = backend dir, argv[2] = mutant). Each edit must match exactly once."""
import sys
from pathlib import Path

PRECHECK = "await snapshotOf(pool, (db) => mintPrecheck(db, services, id, me, session.tokenHash));"
NO_PRECHECK = ("await readMintSnapshot(pool, id).then((s) => { if (!s || (me !== s.caller && me !== s.callee)) "
               "throw new HttpError(404, \"not_found\"); return s; });")
LOCK = "const { call, accounts, friendship, now } = await lockCall(db, id, me);"

MUTANTS = {
    # 1821/1822/1843: no plain-read refusal; only the 404 that the round-1 probe path had (the D-112 skip is dropped too).
    "no_precheck": [("src/rooms/routes.ts", PRECHECK, NO_PRECHECK)],
    # precheck kept but its relationship refusal dropped (only the 404 and D-112 stay).
    "precheck_no_relationship": [("src/rooms/mint-precheck.ts", "if (!eligibility.eligible) throw new HttpError(403, eligibility.reason, true);", "")],
    # 1823: a second probe inside the locked callback, the pre-lock probe kept.
    "probe_after_lock": [("src/rooms/routes.ts", LOCK, LOCK + "\n      await services.media.probe(id).catch(() => undefined);")],
    # 1842 (a): lockPairKeys never calls the hook.
    "hook_dropped_in_db": [("src/db.ts", "    await beforeEach?.();\n    await db.query(\"SELECT pg_advisory_xact_lock_shared(0, $1)\"",
                            "    await db.query(\"SELECT pg_advisory_xact_lock_shared(0, $1)\""),
                           ("src/db.ts", "  await beforeEach?.();\n  await db.query(pair ===", "  await db.query(pair ===")],
    # 1842 (b), the round-1 mutant: the join check passes no hook.
    "hook_dropped_in_join": [("src/rooms/join-check.ts", 'lockPairKeys(db, [parties.caller, parties.callee], "shared", limit)',
                              'lockPairKeys(db, [parties.caller, parties.callee], "shared")')],
}
for field in ["state", "accept_session_digest", "provisioned_once", "nonce", "sid", "provisioning", "cleanup"]:
    MUTANTS[f"recheck_{field}"] = [("src/rooms/mint-snapshot.ts", f"a.{field} === b.{field}", "true")]
# D-224 / F-T-029-1901: the due flag is always false at the route (probe taken for an overdue call).
MUTANTS["due_false"] = [("src/rooms/routes.ts", "needsProbe(snapshot) && !due ?", "needsProbe(snapshot) && !false ?")]

root = Path(sys.argv[1])
for rel, old, new in MUTANTS[sys.argv[2]]:
    path = root / rel
    text = path.read_text()
    if text.count(old) != 1:
        sys.exit(f"{rel}: expected one match, found {text.count(old)}")
    path.write_text(text.replace(old, new))
print("applied", sys.argv[2])

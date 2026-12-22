import sys, pathlib
M = pathlib.Path(sys.argv[1]); name = sys.argv[2]
routes = M/"src/rooms/routes.ts"; snap = M/"src/rooms/mint-snapshot.ts"; jc = M/"src/rooms/join-check.ts"
def sub(p, old, new):
    t = p.read_text()
    assert old in t, (name, old[:60])
    p.write_text(t.replace(old, new, 1))
PROBE = "const room = !refused && needsProbe(snapshot) ? await services.media.probe(id).catch(() => undefined) : undefined;"
if name == "probe_under_lock":
    sub(routes, PROBE, "const room = refused ? 0 : 0;")
    sub(routes, "({ snapshot, room }: Awaited", "({ snapshot, room: _unused }: Awaited")
    sub(routes, "      // The probe was taken before the locks;", "      const room = await services.media.probe(id).catch(() => undefined);\n      // The probe was taken before the locks;")
elif name == "recheck_all":
    sub(snap, "  a.state === b.state &&", "  true || a.state === b.state &&")
elif name == "recheck_nonce_sid":
    sub(snap, "a.nonce === b.nonce && a.sid === b.sid", "true")
elif name == "recheck_keep_only_nonce_sid":
    sub(snap, "a.state === b.state && a.accept_session_digest === b.accept_session_digest && a.provisioned_once === b.provisioned_once", "true")
    sub(snap, "a.provisioning === b.provisioning && a.cleanup === b.cleanup", "true")
elif name.startswith("recheck_"):
    f = name[len("recheck_"):]
    sub(snap, f"a.{f} === b.{f}", "true")
elif name == "attempts_1":
    sub(routes, "const MINT_PROBE_ATTEMPTS = 2;", "const MINT_PROBE_ATTEMPTS = 1;")
elif name == "prelock_lockAccounts":
    sub(jc, "    await lockPairKeys(db, [parties.caller, parties.callee], \"shared\", limit);\n    await limit();\n    await shareAccountRows(db, [parties.caller, parties.callee]);",
        "    await lockAccounts(db, parties.caller, parties.callee);")
    sub(jc, "import { dbNow, lockPairKeys,", "import { dbNow, lockAccounts, lockPairKeys,")
elif name == "prelock_no_budget_in_keys":
    sub(jc, "\"shared\", limit);", "\"shared\");")
elif name == "warmup_mint":
    sub(routes, "const warmed = await warmedProjection(db, friendship.id, services.config.warmup, now);", "const warmed = await warmUp(db, friendship, now, deliver, services);")
    sub(routes, 'import { warmedProjection } from "../consent/warmup.js";', 'import { warmedProjection } from "../consent/warmup.js";\nimport { warmUp } from "../consent/routes.js";')
elif name == "warmup_join":
    sub(jc, "const warmed = await warmedProjection(db, friendship.id, services.config.warmup, now);", "const warmed = await warmUp(db, friendship, now, deliver, services);")
    sub(jc, 'import { warmedProjection } from "../consent/warmup.js";', 'import { warmedProjection } from "../consent/warmup.js";\nimport { warmUp } from "../consent/routes.js";')
else:
    raise SystemExit("unknown " + name)
print("mutated", name)

"""Run after review.py. Expand named columns in scratch tests only."""
import os, pathlib, subprocess
P = pathlib.Path
s = P(os.environ["S"]).resolve()
assert s.parent == P.cwd()/"data"
os.environ.update(TMPDIR=str(s/"tmp"), YAARIAN_DB_TESTS="1", NO_COLOR="1")
for tag in ["accepted-head","release-head","noop011","clean"]:
    d = s/tag/"projects/yaarian/services/backend"
    test = d/"src/room-generation.test.ts"
    src = test.read_text()
    src = src.replace("SELECT id, state, room_ready_at, room_provisioned_once FROM calls ORDER BY id",
        "SELECT id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at, "
        "room_ready_at, room_retry_at, room_provisioned_once, latest_token_exp_at FROM calls ORDER BY id")
    src = src.replace("started_at, updated_at FROM room_provisioning", "started_at, updated_at, released_at FROM room_provisioning")
    test.write_text(src)
    p = subprocess.run(["../../node_modules/.bin/vitest","run","src/room-generation.test.ts"],
        cwd=d,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    (s/(tag+"-verify.log")).write_text(p.stdout)
    print(tag, "expanded projection exit",p.returncode)
    for line in p.stdout.splitlines():
        if line.strip().startswith(("Tests ","AssertionError:", "❯ src/")) or "accepted_at" in line or "released_at" in line:
            print(line.strip())

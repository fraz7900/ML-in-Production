"""Build throwaway copies of the backend, each with one production mutation (PR #183 review). The worktree itself is not edited."""
import io
import os
import subprocess
import tarfile

ROOT = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-183-review-opus"
OUT = f"{ROOT}/data/pr183/copies"
YAARIAN = f"{ROOT}/projects/yaarian"
HEAD = "198cac3c4ed65a284ad82182b1793a280d28865d"
BASE = "a93c4fe0"
CONSENT = "projects/yaarian/services/backend/src/consent"

NOTICE, ROUTES, DELIVERY, V3 = "consent/notice.ts", "consent/routes.ts", "delivery.ts", "consent/v3.ts"
READ = "    const current = await readNotice(fresh, row.id);\n"
BOTH = "row.stamp_a === stamps.a && row.stamp_b === stamps.b;"
FACTS = "      const facts = await mintFacts(db, request.scope, services);\n"
SEAL = "sealOffer({ ...request, arrivedAt: Date.now() }, state"
WARM = "warmedUp: facts.warmed };"

MUTANTS = {
    "nostamp": [(NOTICE, "!mutualAndLive(current) || !sameStamps(current, stamps)", "!mutualAndLive(current)")],
    "onlya": [(NOTICE, BOTH, "row.stamp_a === stamps.a;")],
    "onlyb": [(NOTICE, BOTH, "row.stamp_b === stamps.b;")],
    "nolive": [(NOTICE, "!current || !mutualAndLive(current) || !sameStamps", "!current || !sameStamps")],
    "pushnostamp": [(ROUTES, "true, config.warmup, stamps)", "true, config.warmup)")],
    "noready": [(DELIVERY, "          if (socket.readyState !== socket.OPEN) return;\n          if (socket.bufferedAmount",
                 "          if (socket.bufferedAmount")],
    # generation taken from the row queued by the PUT, not from the read at dispatch
    "stalegen": [(NOTICE, "offerFor(current, recipient,", "offerFor(row as FriendRow, recipient,")],
    # generation read by an earlier statement of the same authorizer
    "splitgen": [(NOTICE, READ, '    const early = (await one<FriendRow>(fresh, "SELECT * FROM friendships WHERE id = $1", [row.id]))!;\n' + READ),
                 (NOTICE, "offerFor(current, recipient,", "offerFor(early, recipient,")],
    # verdict before the mint (the order #172 fixed)
    "warmafter": [(V3, FACTS, FACTS + "      const lateWarm = await warmedUpNow(db, friendshipId, services);\n"),
                  (V3, WARM, "warmedUp: lateWarm };")],
    "warmbefore": [(V3, FACTS, "      const earlyWarm = await warmedUpNow(db, friendshipId, services);\n" + FACTS),
                   (V3, WARM, "warmedUp: earlyWarm };")],
    "ttlprepare": [(V3, SEAL, "sealOffer(request, state")],
    "ttlbeforefacts": [(V3, FACTS, "      const startedAt = Date.now();\n" + FACTS),
                       (V3, SEAL, "sealOffer({ ...request, arrivedAt: startedAt }, state")],
}


def git_archive(rev, *paths):
    return subprocess.run(["git", "archive", rev, *paths], cwd=ROOT, check=True, capture_output=True).stdout


def extract(data, target):
    with tarfile.open(fileobj=io.BytesIO(data)) as tar:
        tar.extractall(target, filter="data")


def make(name):
    top = f"{OUT}/{name}"
    os.makedirs(top, exist_ok=True)
    extract(git_archive(HEAD, "projects/yaarian/services", "projects/yaarian/tsconfig.base.json", "projects/yaarian/package.json"), top)
    for link in ("node_modules", "packages"):
        path = f"{top}/projects/yaarian/{link}"
        if not os.path.lexists(path):
            os.symlink(f"{YAARIAN}/{link}", path)
    return top


def main():
    make("head")
    # The production change undone: consent/ from the base, every test from the head.
    extract(git_archive(BASE, CONSENT), make("undone"))
    for name, edits in MUTANTS.items():
        top = make(name)
        for file, old, new in edits:
            path = f"{top}/projects/yaarian/services/backend/src/{file}"
            with open(path) as handle:
                text = handle.read()
            assert text.count(old) == 1, (name, file, old, text.count(old))
            with open(path, "w") as handle:
                handle.write(text.replace(old, new))
    print("ok", len(MUTANTS) + 2)


main()

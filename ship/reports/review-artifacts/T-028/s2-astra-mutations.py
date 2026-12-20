"""Run from the repository root after installing dependencies and building shared.
Pass a fresh ignored worktree data directory as the only argument.
"""
import pathlib, subprocess, os, sys
root = pathlib.Path.cwd()
scratch = pathlib.Path(sys.argv[1]).resolve()
assert scratch.parent == root / "data"
scratch.mkdir(exist_ok=True)
modules = root / "projects/yaarian/node_modules"
if not (scratch / "node_modules").exists():
    (scratch / "node_modules").symlink_to(modules)
def export(commit, name):
    dest = scratch / name
    dest.mkdir()
    archive = subprocess.check_output(["git", "archive", commit + ":projects/yaarian/services/backend"])
    subprocess.run(["tar", "-x"], cwd=dest, input=archive, check=True)
    return dest
def run(dest, pattern=""):
    args = [str(modules / ".bin/vitest"), "run", "src/revision.test.ts"]
    if pattern:
        args += ["-t", pattern]
    with (dest / "results").open("w") as log:
        result = subprocess.run(args, cwd=dest, env=dict(os.environ, YAARIAN_DB_TESTS="1", TMPDIR=str(scratch)),
                                stdout=log, stderr=subprocess.STDOUT)
    print(dest.name, result.returncode, flush=True)
dest = export("c71c45b", "migration")
filename = "010_room_generation.sql"
(dest/"migrations"/filename).write_bytes(subprocess.check_output(
    ["git", "show", "main:projects/yaarian/services/backend/migrations/"+filename]))
(dest/"migrations/012_noop.sql").write_text("SELECT 1;\n")
run(dest, "migration 011")
mark = "return await servedConsentState(db, friendship, friend, true, true, warmed);"
peek = """const side = friendship.account_a === friend ? "a" : "b";
      const row = (await db.query(`SELECT consent_served_revision_${side} AS r,
        consent_served_value_${side} AS v FROM friendships WHERE id = $1`, [friendshipId])).rows[0];
      return { ...sent, revision: row.r + Number(row.v !== consentBits(sent)) };"""
for name, old, new in [
    ("no_socket_check", "if (!delivery.isSubscribed(friend)) return undefined;", ""),
    ("stale_mark", "if (!enabled.has(sender) || !enabled.has(friend)) return undefined;", ""),
    ("send_unmarked", mark, peek),
    ("drop_own_mutual", 'deliver([me], (account) => delivery.event([account], { type: "consent.updated", state }));',
     'if (!state.mutual) deliver([me], (account) => delivery.event([account], { type: "consent.updated", state }));')
]:
    dest = export("c71c45b", name)
    file = dest/"src/consent/routes.ts"
    source = file.read_text()
    assert source.count(old) == 1
    file.write_text(source.replace(old, new))
    run(dest)
run(export("f5e200b", "red"))
# Reuse the unmodified backend with migration 010 and a later no-op, then verify surviving mutants.
probes = pathlib.Path(__file__).with_name("s2-astra-probes.ts").read_text()
for name, pattern in [
    ("migration", "60[1-7] |queued friend job vs|concurrent warm-up"),
    ("stale_mark", "605 "), ("send_unmarked", "606 "), ("drop_own_mutual", "604 ")
]:
    dest = scratch/name
    original = (dest/"src/revision.test.ts").read_text()
    anchor = '  describe("call settings",'
    assert original.count(anchor) == 1
    (dest/"src/probes.test.ts").write_text(original.replace(anchor, probes + "\n" + anchor))
    with (dest/"probes.out").open("w") as log:
        result = subprocess.run([str(modules/".bin/vitest"), "run", "src/probes.test.ts", "-t", pattern],
            cwd=dest, env=dict(os.environ, YAARIAN_DB_TESTS="1", TMPDIR=str(scratch)),
            stdout=log, stderr=subprocess.STDOUT)
    print(name, "probes", result.returncode, flush=True)

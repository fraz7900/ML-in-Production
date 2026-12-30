"""One planted fault per copy of the set, the unchanged try-out on each. Usage: planted.py <fault>...  (one after another)."""
import pathlib
import shutil
import subprocess
import sys

HERE = pathlib.Path(__file__).resolve().parent
APP = HERE.parent.parent / "projects/yaarian"
SET, ROLE = "infra/server/docker-compose.yml", "infra/server/init-role.sql"
DATABASE = "CREATE DATABASE yaarian OWNER yaarian_server;"
PROBE = """        - CMD
        - node
        - -e
        - >-
          fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/readyz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"""
FAULTS = {
    # The same command, but a 503 is good too: the shape of the health check does not change.
    "probe-always-good": (SET, "r.ok ? 0 : 1), () => process.exit(1)", "r.ok ? 0 : 0), () => process.exit(0)"),
    # The same always-good probe, written in the other form Compose has (CMD-SHELL).
    "probe-always-good-shell": (SET, PROBE, """        - CMD-SHELL
        - >-
          node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/readyz').then(() => process.exit(0), () => process.exit(0))\""""),
    # The right probe in the shell form: must stay green.
    "probe-right-shell": (SET, PROBE, """        - CMD-SHELL
        - >-
          node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/readyz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))\""""),
    "member-of-another-role": (ROLE, DATABASE, DATABASE + "\nGRANT pg_read_all_data TO yaarian_server;"),
    "server-logs-a-secret": (SET, "    network_mode: host\n", "    network_mode: host\n    entrypoint: [\"sh\", \"-c\", \"echo made with $$LIVEKIT_API_SECRET; exec node dist/index.js\"]\n"),
    "postgres-probe-on-the-socket": (SET, '"-h", "127.0.0.1", ', ""),
}
for name in sys.argv[1:]:
    file, old, new = FAULTS[name]
    tree = HERE / "planted" / name / "projects/yaarian"
    shutil.copytree(APP / "infra/server", tree / "infra/server", dirs_exist_ok=True)
    (tree / "scripts").mkdir(exist_ok=True)
    shutil.copy(APP / "scripts/try-server-set.ts", tree / "scripts/try-server-set.ts")
    (tree / "package.json").write_text('{"type":"module"}\n')
    text = (tree / file).read_text()
    assert text.count(old) == 1, (name, text.count(old))
    (tree / file).write_text(text.replace(old, new))
    done = subprocess.run([str(APP / "node_modules/.bin/tsx"), str(tree / "scripts/try-server-set.ts"), "yaarian-backend:t051-h3a"],
                          cwd=tree, capture_output=True, text=True)
    (HERE / "planted" / f"{name}.txt").write_text(done.stdout + "--- stderr\n" + done.stderr)
    seen = [one for one in done.stdout.splitlines() if not one.startswith(("ok ", "project ", "settings file"))]
    follows = [one for one in done.stdout.splitlines() if "/readyz follows" in one]
    print(f"== {name}: exit {done.returncode}\n   " + "\n   ".join(seen[:8] + ["(seen) " + one for one in follows]), flush=True)

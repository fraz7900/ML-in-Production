"""One planted fault per copy of the set (the worktree itself is never changed); runs the unchanged try-out on each, side
by side, and prints every line that is not ok. Usage: faults.py <fault>..."""
import pathlib
import shutil
import subprocess
import sys
import threading

HERE = pathlib.Path(__file__).resolve().parent
APP = HERE.parent.parent / "projects/yaarian"
SET, ROLE, EXAMPLE = "infra/server/docker-compose.yml", "infra/server/init-role.sql", "infra/server/server.env.example"
DATABASE = "CREATE DATABASE yaarian OWNER yaarian_server;"
FAULTS = {
    "clean": (SET, "", ""),
    "grant-postgres": (ROLE, DATABASE, DATABASE + "\nGRANT postgres TO yaarian_server;"),
    "role-logs-all": (ROLE, DATABASE, "ALTER ROLE yaarian_server SET log_statement = 'all';\n" + DATABASE),
    "owner-admin": (ROLE, DATABASE, "CREATE DATABASE yaarian;\n\\c yaarian\nGRANT ALL ON SCHEMA public TO yaarian_server;"),
    "password-in-log": (ROLE, DATABASE, DATABASE + "\n\\echo made yaarian_server :password"),
    "aof-on": (SET, '"--appendonly", "no"', '"--appendonly", "yes"'),
    "stop-10s": (SET, "stop_grace_period: 60s", "stop_grace_period: 10s"),
    "health-always-good": (SET, "r.ok ? 0 : 1), () => process.exit(1)", "r.ok ? 0 : 0), () => process.exit(0)"),
    "pg-health-socket": (SET, '"-h", "127.0.0.1", ', ""),
    "example-development": (EXAMPLE, "DEPLOY_ENV=staging", "DEPLOY_ENV=development"),
    # Round 1 (834, 851 to 853), the reviewers' own edits.
    "r1-healthz": (SET, "+ '/readyz')", "+ '/healthz')"),
    "r1-pg-norestart": (SET, "      retries: 30\n    restart: unless-stopped\n    logging: *logs\n\n  redis:",
                        "      retries: 30\n    logging: *logs\n\n  redis:"),
    "r1-trust": (SET, "    environment:\n      POSTGRES_PASSWORD:", "    environment:\n      POSTGRES_HOST_AUTH_METHOD: trust\n      POSTGRES_PASSWORD:"),
    "r1-logs-10g": (SET, 'max-size: "10m"', 'max-size: "10g"'),
    "r1-logs-20m-7": (SET, 'max-size: "10m", max-file: "5"', 'max-size: "20m", max-file: "7"'),
    "r1-sample": (SET, "log_connections=off", "log_transaction_sample_rate=1"),
    "no-depends": (SET, "    depends_on:\n      postgres: { condition: service_healthy }\n      redis: { condition: service_healthy }\n", ""),
}


def run(name: str, results: dict[str, str]) -> None:
    file, old, new = FAULTS[name]
    tree = HERE / "faults" / name / "projects/yaarian"
    shutil.copytree(APP / "infra/server", tree / "infra/server", dirs_exist_ok=True)
    (tree / "scripts").mkdir(exist_ok=True)
    shutil.copy(APP / "scripts/try-server-set.ts", tree / "scripts/try-server-set.ts")
    (tree / "package.json").write_text('{"type":"module"}\n')
    text = (tree / file).read_text()
    if old:
        assert text.count(old) == 1, (name, text.count(old))
        (tree / file).write_text(text.replace(old, new))
    done = subprocess.run([str(APP / "node_modules/.bin/tsx"), str(tree / "scripts/try-server-set.ts"), "yaarian-backend:t051-h3a"],
                          cwd=tree, capture_output=True, text=True)
    seen = [one[:260] for one in done.stdout.splitlines() if not one.startswith(("ok ", "project ", "settings file"))]
    results[name] = f"== {name}: exit {done.returncode}\n   " + "\n   ".join(seen[:8])


results: dict[str, str] = {}
threads = [threading.Thread(target=run, args=(name, results)) for name in sys.argv[1:]]
for thread in threads:
    thread.start()
for thread in threads:
    thread.join()
print("\n".join(results.get(name, f"== {name}: no result") for name in sys.argv[1:]))

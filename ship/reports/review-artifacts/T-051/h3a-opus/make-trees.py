"""Copies the reviewed set and script into one tree per planted fault, so the worktree itself is never changed."""
import pathlib
import shutil

HERE = pathlib.Path(__file__).resolve().parent
SRC = HERE.parent.parent / "projects/yaarian"
SET = "infra/server/docker-compose.yml"
ROLE = "infra/server/init-role.sql"

# name -> (file, old text, new text)
FAULTS = {
    "healthz": (SET, "+ '/readyz')", "+ '/healthz')"),
    "pg-norestart": (SET, "      retries: 30\n    restart: unless-stopped\n    logging: *logs\n\n  redis:",
                     "      retries: 30\n    logging: *logs\n\n  redis:"),
    "trust": (SET, "    environment:\n      POSTGRES_PASSWORD:",
              "    environment:\n      POSTGRES_HOST_AUTH_METHOD: trust\n      POSTGRES_PASSWORD:"),
    "logs-10g": (SET, 'max-size: "10m"', 'max-size: "10g"'),
    "role-logs-all": (ROLE, "CREATE DATABASE", "ALTER ROLE yaarian_server SET log_statement = 'all';\nCREATE DATABASE"),
    "bypassrls": (ROLE, "NOBYPASSRLS", "BYPASSRLS"),
    "owner-admin": (ROLE, "CREATE DATABASE yaarian OWNER yaarian_server;",
                    "CREATE DATABASE yaarian;\n\\c yaarian\nGRANT ALL ON SCHEMA public TO yaarian_server;"),
    "aof-on": (SET, '"--appendonly", "no"', '"--appendonly", "yes"'),
    "no-depends": (SET, "    depends_on:\n      postgres: { condition: service_healthy }\n      redis: { condition: service_healthy }\n", ""),
    "clean": (SET, "", ""),
}

for name, (file, old, new) in FAULTS.items():
    tree = HERE / "trees" / name / "projects/yaarian"
    shutil.copytree(SRC / "infra/server", tree / "infra/server", dirs_exist_ok=True)
    (tree / "scripts").mkdir(exist_ok=True)
    shutil.copy(SRC / "scripts/try-server-set.ts", tree / "scripts/try-server-set.ts")
    (tree / "package.json").write_text('{"type":"module"}\n')
    text = (tree / file).read_text()
    if old:
        assert text.count(old) == 1, (name, text.count(old))
        (tree / file).write_text(text.replace(old, new))
print("trees:", " ".join(FAULTS))

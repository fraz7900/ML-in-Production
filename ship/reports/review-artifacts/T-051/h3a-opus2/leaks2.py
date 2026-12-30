"""On the real set of round 2: every kind of database error with a marker of its own, none may be in a log; then a server
password that differs from the database's (is Postgres healthy, what is said), and back."""
import os
import pathlib
import re
import subprocess
import time

HERE = pathlib.Path(__file__).resolve().parent
APP = HERE / "fresh/projects/yaarian"
ENV = HERE / "server.env"
FN = HERE / "server-fn.sh"


def server(args: str, text: str = "") -> subprocess.CompletedProcess:
    return subprocess.run(["bash", "-c", f"source {FN}; server {args}"], cwd=APP, input=text, capture_output=True, text=True)


ROLE = "exec -T postgres psql -X -At -U yaarian_server -d yaarian"
SQL = r"""CREATE SCHEMA IF NOT EXISTS probe;
CREATE TABLE IF NOT EXISTS probe.t (id int PRIMARY KEY, word text UNIQUE, short varchar(3), ref int REFERENCES probe.t, n int CHECK (n < 5));
INSERT INTO probe.t VALUES (1,'mkunique',NULL,NULL,1),(2,'two',NULL,NULL,1) ON CONFLICT DO NOTHING;
INSERT INTO probe.t VALUES (3,'mkunique');
INSERT INTO probe.t VALUES (4,'mkcheck',NULL,NULL,9);
INSERT INTO probe.t VALUES (5,'mkforeign',NULL,77);
INSERT INTO probe.t VALUES (NULL,'mknotnull');
SELECT 'mktypeint'::int;
SELECT 'mktypeuuid'::uuid;
SELECT 'mktypedate'::timestamptz;
SELECT $1::int \bind 'mkbound' \g
SELECT * FROM probe.t WHERE mkcolumn = 1;
SELECT 'mksyntax' mksyntaxtoken mkother;
SET statement_timeout = '200ms';
SELECT pg_sleep(2), 'mktimeout';
DO $$ BEGIN RAISE EXCEPTION 'mkraise'; END $$;
DO $$ BEGIN RAISE WARNING 'mkwarning'; END $$;
DO $$ BEGIN RAISE LOG 'mklog'; END $$;
"""
told = server(ROLE, SQL)
long = [subprocess.Popen(["bash", "-c", f"source {FN}; server {ROLE} -c \"SELECT pg_sleep(20), '{word}'\""], cwd=APP,
                         stdout=subprocess.PIPE, stderr=subprocess.STDOUT) for word in ("mklostclient", "mkcrash")]
time.sleep(2)
ADMIN = "exec -T postgres psql -X -At -U postgres"
server(f"{ADMIN} -c \"SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE query LIKE '%mklostclient%' AND pid <> pg_backend_pid()\"")
victim = server(f"{ADMIN} -c \"SELECT pid FROM pg_stat_activity WHERE query LIKE '%mkcrash%' AND pid <> pg_backend_pid() LIMIT 1\"").stdout.strip()
print("process killed with -9 in the database:", bool(victim), server(f"exec -T postgres kill -9 {victim}").returncode)
for one in long:
    one.wait()
time.sleep(3)
print("told to the client:", " ".join(sorted(set(re.findall(r"mk[a-z]+", told.stdout + told.stderr)))))
logs = server("logs --no-color --no-log-prefix").stdout
print("markers in any log:", sorted(set(re.findall(r"mk[a-z]+", logs))) or "none")
print("last database log lines:")
print("\n".join("   " + one[:170] for one in server("logs --no-color --no-log-prefix postgres").stdout.splitlines()[-14:]))
server(f"{ADMIN} -d yaarian -c 'DROP SCHEMA probe CASCADE'")

print("\n== the file's password differs from the database's (file changed first)")
good = ENV.read_text()
ENV.write_text(re.sub(r"(?m)^YAARIAN_DB_PASSWORD=.*$", "YAARIAN_DB_PASSWORD=" + "ab" * 32, good))
start = time.time()
up = server("up -d --wait --pull never")
print(f"up exit {up.returncode} after {time.time() - start:.0f} s: {up.stderr.strip().splitlines()[-1][:200]}")
print(server("ps -a --format '{{.Service}} {{.Status}}'").stdout.strip())
for service in ("postgres", "backend"):
    print(service, "says:", server(f"logs --no-color --no-log-prefix --tail 2 {service}").stdout.strip()[-260:])
ENV.write_text(good)
up = server("up -d --wait --pull never")
print("back: exit", up.returncode)

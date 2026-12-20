"""Run with python3 -B in a disposable git archive of 05e9730 with locked dependencies and shared built."""
from pathlib import Path
import os, subprocess
base = Path("projects/yaarian")
backend = base / "services/backend"
migration = backend / "migrations/012_consent_receipts.sql"
routes = backend / "src/consent/routes.ts"
suite = "src/consent-receipts.test.ts"
def check(label, file, old, new, *args):
    original = file.read_text()
    assert original.count(old) == 1
    try:
        file.write_text(original.replace(old,new))
        p = subprocess.run(["npm","test","-w","@yaarian/backend","--",*args], cwd=base,
            env=dict(os.environ,YAARIAN_DB_TESTS="1"), capture_output=True, text=True, timeout=90)
        print(label, p.returncode, flush=True)
        for line in (p.stdout+p.stderr).splitlines():
            if any(s in line for s in (" Tests ", "AssertionError:", "duplicate key", " FAIL ")):
                print(line[:150],flush=True)
    finally:
        file.write_text(original)
end = migration.read_text()
check("1001 reset non-default account fields",migration,end,end+"\nUPDATE accounts SET client_version = NULL, interests = '{}', profile_set = false;\n","src/consent-migration.test.ts")
check("1002 reissue queued offer with captured generation on dispatch",routes,
    "authorize, offer));","authorize, state.mutual ? offerFor(friendship, account, state) : offer));",suite,"-t","901")
check("settings revision input accepted",routes,"parse(CallSettingsUpdate, request.body)","parse(CallSettingsState, request.body)",suite,"src/backend.test.ts")
for name in ("013_later.sql","999_noop.sql"):
    later=backend/"migrations"/name
    with later.open("x") as f: f.write("SELECT 1;\n")
    check(name,migration,end,end,"src/consent-migration.test.ts")

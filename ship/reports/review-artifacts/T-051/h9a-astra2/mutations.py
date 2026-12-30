"""Run from the scratch copy only. Restore each source before planting the next fault."""
from pathlib import Path
import subprocess
import os
assert Path.cwd().name == "h9a-astra2"
assert os.environ["YAARIAN_TEST_DATABASE"] == "yaarian_t051h9a_a2_test"
cli = Path("src/staff/waiting.ts")
sql = Path("src/staff/urgent.ts")
base="src/staff/waiting.test.ts"
proc="src/staff/waiting-process.test.ts"
faults = [
    ("reader",cli,"await urgentWaiting(pool, account).then", "await urgentWaiting(pool, account).then(() => urgentWaiting(pool)).then",base,"one line, exit codes"),
    ("preserved",sql,"WHERE closed_at IS NULL","WHERE NOT preserved AND closed_at IS NULL",base,"one line, exit codes"),
    ("budget",sql,"2_000","6_000",base,"gives up after"),
    ("cut",cli,'  pool.on("connect", (client) => client.on("error", () => undefined));\n  pool.on("error", () => undefined);','',proc,"F-T-051-864"),
    ("no-close-limit",cli,"CLOSE_LIMIT_MS = 500","CLOSE_LIMIT_MS = 20_000",proc,"goodbye"),
    ("race",cli,"if (left) return;","if (left) return;\n  if (code === 0) return lastWord('look_failed');",proc,"after the answer"),
    ("account-error",cli,'"unknown_account"','"look_failed"',base,"one fixed word"),
    ("write-hang",cli,"setTimeout(notWritten, SAY_LIMIT_MS);","",proc,"full pipe"),
    ("no-callback-guard",cli,'process.on("uncaughtException", failed);','',proc,"socket callback"),
    ("slow-hard",cli,"HARD_LIMIT_MS = 8_000","HARD_LIMIT_MS = 10_500",proc,"hard limit"),
]
for name,path,before,after,test,pattern in faults:
    original = path.read_text()
    assert original.count(before)==1, name
    try:
        path.write_text(original.replace(before,after))
        run = subprocess.run(["flock","-w","7000","/tmp/yaarian-tests-b.lock","node_modules/.bin/vitest","run",test,
                              "--maxWorkers=2","-t",pattern],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,
                             env=dict(os.environ,NO_COLOR="1"))
        Path(name+".log").write_text(run.stdout)
        print(name,run.returncode,[s.strip() for s in run.stdout.splitlines() if "FAIL " in s or "Tests " in s],flush=True)
    finally:
        path.write_text(original)

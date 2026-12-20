"""Run from an isolated 05e9730 export with dependencies and the adjacent probes file."""
import subprocess, os
from pathlib import Path
root=Path("projects/yaarian")
src=root/"services/backend/src"
file=src/"consent/routes.ts"
original=file.read_text()
suite=(src/"consent-receipts.test.ts").read_text()
extra=src/"identity.test.ts"
with extra.open("x") as out:
    out.write(suite.rsplit("});",1)[0]+Path(__file__).with_name("s2b-astra-probes.ts").read_text()+"});\n")
anchor="        queueConsent(deliver, delivery, friendship, friend, friendState, authorize);"
mutant="""        const queued = offerFor(friendship, friend, friendState);
        const reseal: AuthorizeDelivery = async (db, protocol) => {
          if (!await authorize(db, protocol)) return false;
          queued.receipt = offerFor(friendship, friend, friendState).receipt;
          return true;
        };
        deliver([friend], recipient => delivery.event([recipient],
          {type: "consent.updated", state: friendState}, reseal, queued));"""
assert original.count(anchor)==1
try:
    file.write_text(original.replace(anchor,mutant))
    for args in (["src/consent-receipts.test.ts"],["src/identity.test.ts","-t","1002"]):
        p=subprocess.run(["npm","test","-w","@yaarian/backend","--",*args],cwd=root,
            env=dict(os.environ,YAARIAN_DB_TESTS="1"),capture_output=True,text=True,timeout=60)
        print(args,p.returncode)
        for line in (p.stdout+p.stderr).splitlines():
            if " Tests " in line or "AssertionError:" in line: print(line)
finally:
    file.write_text(original)

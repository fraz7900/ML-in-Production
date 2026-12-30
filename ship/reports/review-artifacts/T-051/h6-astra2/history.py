"""Replay one iteration of the table with incorrect previous after a cut."""
from pathlib import Path
import subprocess

here=Path(__file__).resolve().parent
table=(here/'table.mts').read_text()
script=(here/'copy.sh').read_text()
path=here/'history.sh'
trial=here/'history.mts'
table=table.replace('./copy.sh','./history.sh')
table=table.replace('for (let n = 1; n <= calls; n++) {','for (const n of [clean.state().log.indexOf("tag:ready")+1]) {')
table=table.replace('assert.ok(previous !== "-" && previous !== ready, where);','assert.ok(previous !== "-" && previous !== ready, where); console.log("table accepted",at.tagsNow());')
trial.write_text(table)
lines=script.splitlines(True)
assert 'in_service' in lines[265]
lines[265]='  if [[ $pending_deploy == "$1" ]]; then tag yaarian-backend:a previous; fi; in_service "$1"\n'
try:
    path.write_text(''.join(lines))
    subprocess.run(['node','--test-name-pattern','deploy c on b, cut off at every call, then deploy c',trial],check=True)
finally:
    path.write_text(script)

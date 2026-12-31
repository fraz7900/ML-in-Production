"""Run from projects/yaarian under slot B. Writes generated sources beside this file."""
from pathlib import Path
import subprocess
import sys

root=Path(__file__).resolve().parent
script=Path('infra/server/yaarian.sh').resolve()
original=script.read_text()
table=Path('scripts/server-command.test.ts').read_text().replace('../../../data/h6/','./')
def run(source,pattern=None):
    target=root/'cases.test.mts'
    target.write_text(source)
    args=['npx','--no-install','tsx','--test']
    if pattern:
        args += ['--test-name-pattern',pattern]
    result=subprocess.run(args+[str(target)],capture_output=True,text=True)
    if pattern:
        print('exit',result.returncode,flush=True)
        for line in result.stdout.splitlines():
            if 'not ok' in line or '✖' in line or 'AssertionError' in line:
                print(line,flush=True)
    else:
        print(result.stdout,flush=True)
    print(result.stderr[:500],flush=True)
    return result.returncode

head=table.split('describe("yaarian.sh"')[0].replace('../infra/server/yaarian.sh',script.as_uri())
if 'probes' in sys.argv:
    sys.exit(run(head+(root/'probes.ts').read_text()))

faults=[
    ('  tag_of[$1]=${1:7:12}', '  tag_of[$1]=${1:7:12}\n  revision[$1]=""', 'a name that could not be asked'),
    ('  gather\n  permit "$target" "$1" "$2" || fail "$why. The server', '  :\n  permit "$target" "$1" "$2" || fail "$why. The server', 'a container started by hand between'),
    ('    ((said != 0)) || return 0','    return 0','a stop that was not seen'),
    ('  deadline=0\n  return 1','  deadline=$SECONDS\n  return 1','never ready: back by itself')
]
mutant=root/'mutant.sh'
for n,(old,new,pattern) in enumerate(faults,1):
    assert original.count(old)==1
    print('Fault',n,pattern,flush=True)
    mutant.write_text(original.replace(old,new))
    rows=table.replace('../infra/server/yaarian.sh',mutant.as_uri())
    try:
        if run(rows,pattern)==0:
            print('No failure in focused run. Running the whole table.',flush=True)
            run(rows,'.')
    finally:
        mutant.write_text(original)

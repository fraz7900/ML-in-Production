"""From worktree root under the review flock. Node 24 native TypeScript."""
from pathlib import Path
import subprocess
import sys

here = Path(__file__).resolve().parent
app = here.parents[1] / 'projects/yaarian'
source = app / 'infra/server/yaarian.sh'
table = (app / 'scripts/server-command.test.ts').read_text()
table = table.replace('../../../data/h6/', './').replace('../infra/server/yaarian.sh', './copy.sh')
original = source.read_text()
copy = here / 'copy.sh'
copy.write_text(original)
if sys.argv[1] == 'probes':
    tests = table.split('const deploy = (step:')[0] + (here/'cases.txt').read_text()
    path = here / 'probes.mts'
    path.write_text(tests)
    sys.exit(subprocess.run(['node',*sys.argv[2:],path]).returncode)

# One changed line in each copy. Use the matching committed test by name.
cases = [
    (22,'max_restarts=3','max_restarts=4','healthy after three restarts'),
    (130,'786195022','786195023','a statement that commits'),
    (188,'[[ $sum == "$mine" ]]','true','a file that the database lacks'),
    (245,'--no-deps ','','the stop gets 90'),
    (98,' && answers','','1053 Docker'),
    (98,'$c_image == "$1" && ','','a new version'),
    (98,'$c_image == "$1"','( -n ${end:-} || $c_image == "$1" )','an old container that stays'),
]
path = here / 'table.mts'
path.write_text(table)
try:
    for line,old,new,pattern in cases:
        lines=original.splitlines(keepends=True)
        assert old in lines[line-1]
        lines[line-1]=lines[line-1].replace(old,new)
        copy.write_text(''.join(lines))
        print('mutated line',line,old,'to',new,flush=True)
        result=subprocess.run(['node','--test-name-pattern',pattern,path],text=True,capture_output=True)
        print(result.returncode, (result.stdout+result.stderr)[:700],flush=True)
finally:
    copy.write_text(original)

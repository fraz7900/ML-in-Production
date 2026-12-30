"""Run from repo root under b lock, one program at a time."""
import subprocess,sys
from pathlib import Path
root=Path(__file__).resolve().parent
y=Path('projects/yaarian').resolve()
def check(*args,cwd=None):
    print('start',args[0],args[1])
    rc=subprocess.run(args,cwd=cwd).returncode
    print('exit',rc)
    return rc
if sys.argv[1]=='real':
    check('python3','-u',root/'real.py')
    check('python3','-u',root/'duration.py')
    check('npm','run','typecheck',cwd=y)
    check('npx','--no-install','eslint','.','--ignore-pattern','apps/mobile/data/**',cwd=y)
elif sys.argv[1]=='delta':
    check('python3','-u',root/'delta.py')
    check('node',root/'probe.mjs','^all well|^a proxy|^ready: 200|^services answer|memory limit 2|half a line|^everything of docker|^children|^info: a path|^date: hangs|^curl: hangs|^flock: hangs|^awk: hangs')
elif sys.argv[1]=='mutate':
    check('python3','-u',root/'mutations.py')
    check('node',root/'mutate.mjs')
elif sys.argv[1]=='limits':
    check('python3','-u',root/'limits.py')
    check('python3','-u',root/'delta.py')

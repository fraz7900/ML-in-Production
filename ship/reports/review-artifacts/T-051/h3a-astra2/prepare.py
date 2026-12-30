from pathlib import Path
import shutil,subprocess
s=Path(__file__).resolve().parent
art=Path('/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051')
op=art/'h3a-opus'
old='/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/h3a-opus'
for src in [op/'signals.py',op/'leaks.sh',op/'restarts.sh',op/'slow-stop.sh',op/'first-start.sh',op/'second-start.sh',op/'config-probes.sh',op/'make-trees.py',art/'F-T-051-847-848.py',art/'F-T-051-849.sh',art/'F-T-051-850.py']:
    text=src.read_text().replace(old,str(s)).replace('yaarian-set-rev-o','yaarian-set-rev2-a').replace('yaarian-set-rev-a','yaarian-set-rev2-a').replace('tests-b.lock','tests-a.lock').replace('13000','28531')
    text=text.replace("dir='data'", "dir='data/h3a-astra2'").replace('python3 "$S/fill.py"','test -s "$S/server.env" || exit 1')
    text=text.replace('assert project\n', '''if case == 'missing':
    assert rc==1 and 'missing: script' in output and not list((base/'data').glob('server-set-try-*'))
assert project
''')
    text=text.replace('time timeout 100','time timeout 22')
    (s/src.name).write_text(text)
src=Path('projects/yaarian').resolve()
dest=s/'fresh/projects/yaarian'
for name in ['scripts','infra/server','services/backend/src','packages/shared/src']:
    shutil.copytree(src/name,dest/name,dirs_exist_ok=True)
for name in ['','services/backend','packages/shared']:
    for f in (src/name).glob('*.json'):
        if f.name!='package-lock.json':
            shutil.copy(f,dest/name/f.name)
mods=dest/'node_modules'
(mods/'@yaarian').mkdir(parents=True,exist_ok=True)
for f in (src/'node_modules').iterdir():
    if f.name!='@yaarian' and not (mods/f.name).is_symlink():
        (mods/f.name).symlink_to(f)
for f in ['packages/shared','services/backend']:
    p=mods/'@yaarian'/Path(f).name
    if not p.exists(): p.symlink_to(dest/f)

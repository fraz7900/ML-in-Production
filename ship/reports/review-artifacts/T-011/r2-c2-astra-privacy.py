"""From projects/yaarian after replay. Scan additions, artifacts and an unmodified failure without printing identifiers."""
from pathlib import Path
import subprocess, os, re, tempfile
runner=Path(__file__).with_name(Path(__file__).name.replace('-privacy','-replay'))
exec(runner.read_text().rsplit('failed=[]',1)[0])
for ref in ('892562d','3839443'):
    diff=subprocess.check_output(['git','diff','-U0',ref+'..HEAD','--','.'],text=True)
    additions='\n'.join(s[1:] for s in diff.splitlines() if s.startswith('+') and not s.startswith('+++'))
    print(ref,'to HEAD additions',scan(additions))
    assert not any(scan(additions).values())
for f in runner.parent.glob(runner.name.replace('-replay.py','-*')):
    if any(scan(f.read_text()).values()): raise AssertionError('unsafe saved artifact')
print('artifact scan passed')
for rev in ('892562d','HEAD'):
    d=work/rev
    d.mkdir()
    (d/'node_modules').symlink_to(root/'node_modules',target_is_directory=True)
    shutil.copy(root/'package.json',d)
    (d/'scripts').mkdir()
    for f in (root/'scripts').glob('*.ts'):
        (d/'scripts'/f.name).write_bytes(subprocess.check_output(['git','show',rev+':projects/yaarian/scripts/'+f.name]))
    proc=subprocess.run(['node','--import','tsx','scripts/e2e-consent-call.ts'],cwd=d,text=True,capture_output=True,
                        env=dict(os.environ,YAARIAN_E2E_BASE_URL='http://127.0.0.1:4000/invalid/'))
    assert proc.returncode and 'expected a bare loopback HTTP origin' in proc.stderr
    print(rev,'rejected invalid path',proc.returncode,scan(proc.stderr))

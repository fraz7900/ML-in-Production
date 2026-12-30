"""Isolated tool tests. Fake Docker never creates resources or contacts the daemon."""
import os,shutil,signal,subprocess,time,fcntl
from pathlib import Path
s=Path(__file__).resolve().parent
app=Path('projects/yaarian').resolve()
fake='''#!/usr/bin/python3
import os,signal,time,sys
from pathlib import Path
tree=Path(__file__).resolve().parent
case=tree.name
args=sys.argv[1:]
def pause():
    if case=='trap0':
        signal.signal(signal.SIGTERM,lambda *_:sys.exit(0))
    (tree/'sync').write_text('ready')
    time.sleep(0.25 if case=='pipe-stop' else 8)
if args==['version'] and case=='daemon':
    sys.exit(1)
if args==['compose','version'] and case in ('early','trap0'):
    pause()
if args[:2]==['image','inspect']:
    if case.startswith('image') and args[2].startswith('redis:'):
        pause()
    if case.startswith('pipe') or case=='absent':
        sys.exit(1)
if case.startswith('pipe') and args not in (['version'],['compose','version']):
    if case=='pipe-stop' and 'down' in args and not (tree/'sync').read_text():
        pause()
    sys.exit(1)
if 'up' in args: sys.exit(1)
'''
def run(case):
    tree=s/case
    tree.mkdir(exist_ok=True)
    (tree/'sync').write_text('')
    copy=tree/'projects/yaarian'
    shutil.copytree(app/'infra/server',copy/'infra/server',dirs_exist_ok=True)
    (copy/'scripts').mkdir(exist_ok=True)
    ts='scripts/try-server-set.ts'
    code=(app/ts).read_text()
    if case=='image-old':
        code=subprocess.check_output(['git','show','b468352773ab29cae69f28fbf9db61eea6ab7621:projects/yaarian/'+ts],text=True)
    (copy/'scripts/try-server-set.mts').write_text(code)
    if case!='no-docker':
        (tree/'docker').write_text(fake)
        (tree/'docker').chmod(0o700)
    if case!='no-script' and not (tree/'script').exists():
        (tree/'script').symlink_to(shutil.which('script'))
    rd,wr=os.pipe()
    fill=0
    if case.startswith('pipe'):
        fill=fcntl.fcntl(wr,fcntl.F_GETPIPE_SZ)
        assert os.write(wr,b'x'*fill)==fill
    child=subprocess.Popen([shutil.which('node'),'scripts/try-server-set.mts','yaarian-backend:t051-h3a'],
        env=dict(os.environ,PATH=str(tree)),cwd=copy,stdout=subprocess.PIPE,stderr=wr)
    os.close(wr)
    start=time.monotonic()
    if case in ('early','trap0','image','image-old','pipe-stop'):
        while not (tree/'sync').read_text():
            assert time.monotonic()-start<6
            time.sleep(.01)
        child.send_signal(signal.SIGINT)
        start=time.monotonic()
    if fill:
        time.sleep(1 if case=='pipe' else 7)
        exited=child.poll()
        assert len(os.read(rd,fill))==fill
    out=child.communicate(timeout=20)[0].decode()
    err=os.read(rd,8192).decode()
    os.close(rd)
    files=list(tree.glob('data/server-set-try-*/server.env'))
    for f in files: f.write_text('')
    report=f'{case} exit {child.returncode} {time.monotonic()-start:.2f}s settings={len(files)}\n'+out+'stderr='+repr(err)
    if fill: report+='\nexit before drain='+repr(exited)
    (s/(case+'.txt')).write_text(report)
    print(report,flush=True)
for case in ['no-docker','daemon','no-script','early','trap0','absent']:
    run(case)
for case in ['image','image-old','pipe','pipe-stop']:
    run(case)

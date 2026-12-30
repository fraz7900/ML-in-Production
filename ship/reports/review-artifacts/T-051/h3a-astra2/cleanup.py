"""From worktree root with Node 24. Each test under the assigned lock separately."""
from pathlib import Path
import os,sys,subprocess,signal,shutil,re,time
s=Path(__file__).resolve().parent
if len(sys.argv)==1:
    for case in ['killed','full','away','away-full']:
        subprocess.run(['flock','-w','7000','/tmp/yaarian-tests-a.lock','python3',__file__,case],check=True)
    sys.exit(0)
case=sys.argv[1]
tree=s/case
app=tree/'projects/yaarian'
shutil.copytree('projects/yaarian/infra/server',app/'infra/server',dirs_exist_ok=True)
(app/'scripts').mkdir(exist_ok=True)
shutil.copy('projects/yaarian/scripts/try-server-set.ts',app/'scripts/try-server-set.mts')
shim=tree/'docker'
shim.write_text("""#!/usr/bin/env python3
import os,sys
from pathlib import Path
here=Path(__file__).resolve().parent
args=sys.argv[1:]
if args[0]=='compose' and '-p' in args:
    (here/'project').write_text(args[args.index('-p')+1])
if here.name.startswith('away'):
    if 'down' in args and '--timeout' in args:
        (here/'unavailable').touch()
    if (here/'unavailable').exists():
        with (here/'refused').open('a') as log: print(args[0],file=log)
        sys.exit(1)
os.execv("""+repr(shutil.which('docker'))+""",['docker',*args])
""")
shim.chmod(0o700)
out=tree/'output'
with open('/dev/full' if case.endswith('full') else out,'wb') as stream:
    child=subprocess.Popen(['node','scripts/try-server-set.mts','yaarian-backend:t051-h3a'],cwd=app,
        stdout=subprocess.PIPE if case=='killed' else stream,stderr=subprocess.PIPE,
        env=dict(os.environ,PATH=str(tree)+':'+os.environ['PATH']))
    if case=='killed':
        for line in child.stdout:
            stream.write(line)
            if b'ok   /readyz:' in line:
                time.sleep(.5)
                child.kill()
                break
    _,err=child.communicate(timeout=300)
project=(tree/'project').read_text()
assert re.fullmatch('yaarian-set-try-[0-9a-f]{8}',project)
def left():
    rows=[]
    for args in [['ps','-aq'],['network','ls','-q'],['volume','ls','-q']]:
        rows.append(subprocess.check_output(['docker',*args,'--filter','label=com.docker.compose.project='+project],text=True).strip())
    return rows
output=out.read_text() if out.exists() else '/dev/full'
settings=list((tree/'data').glob('server-set-try-*/server.env'))
summary=[case,project,'exit '+str(child.returncode),'stdout tail '+output[-640:],'stderr '+repr(err),'left '+repr(left()),'settings '+repr([(str(f),oct(f.stat().st_mode & 0o777)) for f in settings])]
if any(left()):
    cmd=['docker','compose','-p',project,'down','--remove-orphans']
    if out.exists(): assert ' '.join(cmd) in output
    subprocess.run(cmd,cwd=app,check=True)
    summary.append('after printed command '+repr(left()))
assert not any(left())
for f in settings: f.write_text('')
print('\n'.join(summary),flush=True)
(s/(case+'.txt')).write_text('\n'.join(summary))

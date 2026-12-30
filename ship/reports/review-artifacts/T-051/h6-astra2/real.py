"""One isolated in-memory Compose set. Run under flock from the worktree."""
import os
from pathlib import Path
import re
import secrets
import subprocess
import tempfile
import time

here = Path(__file__).resolve().parent
infra = here.parents[1] / 'projects/yaarian/infra/server'
project = 'yaarian-set-rev10-a2b'
failed = 'h6-rev10-a-fail2b'
backend = 'yaarian-backend:'
env = dict(PATH=os.environ['PATH'], HOME=os.environ['HOME'])
compose = ['docker', 'compose', '-p', project]
script = here / 'real.sh'
src = (infra/'yaarian.sh').read_text()
src = src.replace('project=yaarian-server','project='+project)
src = src.replace('-f "$dir/docker-compose.yml"', f'-f "{infra}/docker-compose.yml" -f "{infra}/docker-compose.try.yml"')
src = src.replace('dk run --rm', 'dk run --name "$project-check-$BASHPID" --rm')
script.write_text(src)

def run(*args):
    p = subprocess.run(args, env=env, text=True, capture_output=True, timeout=180)
    if p.returncode:
        raise RuntimeError((args[:2],p.returncode))
    return p.stdout.strip()

def inventory():
    return [run('docker','ps','-a','--filter','name='+project,'--format','{{.Names}}'),
            run('docker','network','ls','--filter','name='+project,'--format','{{.Name}}'),
            run('docker','image','ls',project,'--format','{{.Repository}}:{{.Tag}}'),
            run('docker','image','ls',backend+failed,'--format','{{.Repository}}:{{.Tag}}')]

def cleanup():
    containers,networks,tags,extra = inventory()
    for service in ['backend','redis','postgres']:
        name = project+'-'+service+'-1'
        if name in containers.splitlines():
            print('stopping',name)
            run('docker','stop','--time','60',name)
            run('docker','container','rm',name)
    if networks == project+'_default':
        run('docker','network','rm',networks)
    for tag in ['pending-back','pending-deploy','previous','ready','live']:
        name = project+':'+tag
        if name in tags.splitlines():
            print('untag',name)
            run('docker','image','rm',name)
    if extra == backend+failed:
        print('untag',extra)
        run('docker','image','rm',extra)
    print('remaining containers, networks, project tags, test image',inventory())
    assert not any(inventory())

def verify_running(tag):
    expected = run('docker','image','inspect','--format','{{.Id}}',backend+tag)
    actual = run('docker','inspect','--format','{{.Image}} {{.State.Status}} {{.State.Health.Status}}',project+'-backend-1')
    print('observed',actual)
    assert actual == expected+' running healthy'

def command(*args,code=0):
    start=time.monotonic()
    p=subprocess.run(['bash',script,settings,*args],env=env,capture_output=True,text=True,timeout=220)
    output=p.stdout+p.stderr
    assert all(s not in output for s in private.values())
    print(*args,'exit',p.returncode,'seconds',round(time.monotonic()-start,2))
    print(output,end='')
    assert p.returncode==code
    return output

assert not any(inventory())
for tag in ['t051-h3a','t051-h9a']:
    print(tag,run('docker','image','inspect','--format','{{.Id}}',backend+tag))
fixture=here/'failed'
fixture.mkdir(exist_ok=True)
(fixture/'Dockerfile').write_text('FROM yaarian-backend:t051-h9a\nCOPY 048_fail.sql /app/services/backend/migrations/048_fail.sql\n')
sql=fixture/'048_fail.sql'
sql.write_text('-- back: yes\nSELECT 1/0;\n')
sql.chmod(0o644)
private={k:secrets.token_hex(32) for k in ['YAARIAN_DB_ADMIN_PASSWORD','YAARIAN_DB_PASSWORD','DISCOVERY_CURSOR_SECRET','LIVEKIT_API_KEY','LIVEKIT_API_SECRET']}
values=dict(private,YAARIAN_PG_PORT='57520',YAARIAN_REDIS_PORT='57521',PORT='57522',LIVEKIT_WEBHOOK_PORT='57523',YAARIAN_BACKEND_IMAGE=project+':live')
template=(infra/'server.env.example').read_text()
for key,value in values.items():
    template,n=re.subn('^'+key+'=.*$',key+'='+value,template,flags=re.M)
    assert n==1
with tempfile.NamedTemporaryFile(mode='w',dir=here) as f:
    f.write(template)
    f.flush()
    settings=f.name
    env['YAARIAN_SERVER_ENV']=settings
    compose.extend(['--env-file',settings,'-f',infra/'docker-compose.yml','-f',infra/'docker-compose.try.yml'])
    assert 'postgres_data' not in run(*compose,'config','--format','json')
    try:
        run('docker','build','--network','none','--pull=false','-t',backend+failed,fixture)
        run(*compose,'up','-d','--wait','--pull','never','postgres','redis')
        command('deploy','t051-h3a')
        verify_running('t051-h3a')
        command('deploy','t051-h9a')
        verify_running('t051-h9a')
        command('status')
        command('back')
        verify_running('t051-h3a')
        output=command('deploy',failed,code=1)
        assert 'Back in service: t051-h3a' in output
        verify_running('t051-h3a')
        command('status')
    finally:
        cleanup()

"""Run from the worktree under the assigned flock. Uses only local images and a disposable tmpfs set."""
import hashlib, os, re, secrets, shutil, signal, subprocess, time
from pathlib import Path

here = Path(__file__).resolve().parent
server = here.parents[1]/'projects/yaarian/infra/server'
project = 'yaarian-set-rev10-a'
backend = 'yaarian-backend:'
prefix = 'h6-rev10-a-'
env = dict(HOME=os.environ['HOME'], PATH=os.environ['PATH'])
docker = shutil.which('docker')
script = here/'real.sh'
settings = here/'review file.env'
env['YAARIAN_SERVER_ENV'] = str(settings)
images = []
source = (server/'yaarian.sh').read_text()
source = source.replace('project=yaarian-server','project='+project)
source = source.replace('-f "$dir/docker-compose.yml"',f'-f "{server}/docker-compose.yml" -f "{server}/docker-compose.try.yml"')
source = source.replace('dk run --rm', 'dk run --name "$project-check-$BASHPID" --rm')
script.write_text(source)
compose = [docker,'compose','-p',project,'--env-file',settings,'-f',server/'docker-compose.yml','-f',server/'docker-compose.try.yml']
def run(*args, ok=True):
    p = subprocess.run(args,env=env,capture_output=True,text=True,timeout=100)
    if ok and p.returncode:
        raise RuntimeError(f'{args[:2]} failed ({p.returncode})')
    return p.stdout.strip()
def dc(*args):
    return run(*compose,*args)
def sql(query):
    return dc('exec','-T','postgres','psql','-XAt','-U','yaarian_server','-d','yaarian','-c',query)
def tags():
    return run(docker,'image','ls',project,'--format','{{.Tag}}={{.ID}}')
def backend_id():
    c = dc('ps','-aq','backend')
    return run(docker,'inspect','--format','{{.Image}} {{.State.Status}}',c) if c else '-'
def up(*services):
    dc('up','-d','--pull','never',*services)
    print('server up -d',backend_id())
def make(kind,first,body,broken=False):
    folder=here/kind
    migrations=folder/'migrations'
    migrations.mkdir(parents=True,exist_ok=True)
    (folder/'Dockerfile').write_text('FROM yaarian-backend:t051-h9a\nCOPY migrations/ /app/services/backend/migrations/\n')
    (migrations/'048_review.sql').write_text(first+'\n'+body+'\n')
    if broken:
        (migrations/'049_fails.sql').write_text('-- back: no: test\nSELECT 1/0;\n')
    migrations.chmod(0o755)
    for migration in migrations.glob('*.sql'):
        migration.chmod(0o644)
    name=backend+prefix+kind
    assert not run(docker,'image','ls','-q',name)
    run(docker,'build','--network','none','--pull=false','-t',name,folder)
    images.append(name)
    print('built',name,run(docker,'image','ls','-q',name))
def cli(*args,cut=False,delay=False):
    print('command',*args)
    e = dict(env,PORT='1',YAARIAN_BACKEND_IMAGE='ignored')
    if delay:
        proxy=here/'proxy'
        proxy.mkdir(exist_ok=True)
        stub=proxy/'docker'
        stub.write_text('#!/bin/bash\nif [[ $1 == run ]]; then sleep 7; fi\nexec '+docker+' "$@"\n')
        stub.chmod(0o755)
        e['PATH']=str(proxy)+':'+env['PATH']
    p=subprocess.Popen(['bash',os.path.relpath(script),os.path.relpath(settings),*args],env=e,start_new_session=True,
                       stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    hit=False
    for line in p.stdout:
        assert all(v not in line for v in private)
        print(line,end='')
        if cut and 'waiting until' in line:
            hit=True
            os.killpg(p.pid,signal.SIGHUP)
    code=p.wait()
    assert hit==cut and hashlib.sha256(settings.read_bytes()).digest()==digest
    print('exit',code)
    return code
def down():
    dc('down')
    for tag in ['pending-back','pending-deploy','previous','ready','live']:
        ref=project+':'+tag
        if run(docker,'image','ls','-q',ref):
            run(docker,'image','rm',ref)
def fresh():
    up('--wait','postgres','redis')
def snapshot():
    print('tags',tags(),'container',backend_id())
    print('last migration',sql('SELECT max(filename) FROM schema_migrations'))
    cli('status')

assert not tags()
assert not run(docker,'ps','-aq','--filter','name='+project)
assert not run(docker,'network','ls','-q','--filter','name='+project)
keys=['YAARIAN_DB_PASSWORD','YAARIAN_DB_ADMIN_PASSWORD','DISCOVERY_CURSOR_SECRET','LIVEKIT_API_SECRET','LIVEKIT_API_KEY']
private=[secrets.token_hex(32) for k in keys]
values=dict(zip(keys,private))
values.update(YAARIAN_PG_PORT='57520',YAARIAN_REDIS_PORT='57521',PORT='57522',LIVEKIT_WEBHOOK_PORT='57523',YAARIAN_BACKEND_IMAGE=project+':live')
data=(server/'server.env.example').read_text()
for k,v in values.items():
    data,n=re.subn('^'+k+'=.*$',k+'='+v,data,flags=re.M)
    assert n==1
os.umask(0o077)
settings.write_text(data)
digest=hashlib.sha256(settings.read_bytes()).digest()
try:
    assert 'postgres_data' not in dc('config','--format','json')
    make('fail','-- back: yes','SELECT 1/0;')
    make('no','-- back: no: incompatible','CREATE TABLE review_marker(id int);',True)
    make('yes','-- back: yes','SELECT 1;',True)
    fresh()
    assert cli('deploy','t051-h3a')==0
    sql("CREATE TABLE review_rows AS SELECT generate_series(1,123) AS i")
    assert cli('deploy','t051-h9a')==0
    print('rows',sql('SELECT count(*) FROM review_rows'))
    assert cli('back')==0
    snapshot()
    assert cli('deploy',prefix+'fail')==1
    snapshot()
    cli('deploy','t051-h9a',cut=True)
    snapshot()
    assert cli('deploy','t051-h9a')==0
    dc('stop','backend')
    second=project+'-second'
    labels=['--label','com.docker.compose.project='+project,'--label','com.docker.compose.service=backend',
            '--label','com.docker.compose.container-number=2','--label','com.docker.compose.oneoff=False',
            '--label','com.docker.compose.config-hash=review']
    run(docker,'create','--pull','never','--network','none','--name',second,*labels,backend+'t051-h3a')
    print('backend count',len(dc('ps','-aq','backend').splitlines()))
    cli('status')
    cli('deploy','t051-h3a')
    snapshot()
    holder=subprocess.Popen([*compose,'exec','-T','postgres','psql','-XAt','-U','yaarian_server','-d','yaarian','-c',
        'SELECT pg_advisory_xact_lock(786195022), pg_sleep(18)'],env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    time.sleep(1)
    print('migration lock held',sql("SELECT count(*) FROM pg_locks WHERE locktype='advisory' AND objid=786195022 AND granted"))
    cli('deploy','t051-h9a')
    holder.communicate()
    snapshot()
    assert cli('deploy','t051-h9a')==0
    cli('deploy',prefix+'no')
    snapshot()
    cli('back')
    cli('deploy',prefix+'yes')
    print('marker',sql("SELECT to_regclass('review_marker') IS NOT NULL"))
    snapshot()
finally:
    try:
        down()
        for name in images:
            run(docker,'image','rm',name)
        print('cleanup complete')
    finally:
        settings.write_bytes(b'')


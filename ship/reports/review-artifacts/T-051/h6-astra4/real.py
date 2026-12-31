"""From worktree root under slot B. Adapted from h6-astra3/real.py."""
from pathlib import Path
from tempfile import NamedTemporaryFile
import subprocess as sp
import os, time, re, secrets, socket

root = Path(__file__).resolve().parent
server = Path("projects/yaarian/infra/server").resolve()
project = 'yaarian-set-rev13-a'
base, newer = 't051-h3a', 't051-h9a'
late = 'h6-rev13-a-late'
image = 'yaarian-backend:'+late
env = {key: os.environ[key] for key in ('PATH','HOME')}
def docker(*args, check=True):
    r = sp.run(['docker', *args],env=env,capture_output=True,text=True,timeout=130)
    if check and r.returncode:
        raise RuntimeError((args[0],r.returncode))
    return r.stdout.strip()
def inventory():
    containers = docker('ps','-a','--format','{{.Names}}').splitlines()
    nets = docker('network','ls','--format','{{.Name}}').splitlines()
    tags = docker('image','ls','--format','{{.Repository}}:{{.Tag}}').splitlines()
    ours = [n for n in containers+nets+tags if n.startswith(project) or n == image]
    print("objects under test names",ours,flush=True)
    assert not ours
def cleanup():
    for service in ['backend','redis','postgres']:
        name = project+'-'+service+'-1'
        if name in docker('ps','-a','--format','{{.Names}}').splitlines():
            print(docker('stop',name),flush=True)
            print(docker('container','rm',name),flush=True)
    net=project+'_default'
    if net in docker('network','ls','--format','{{.Name}}').splitlines():
        print(docker('network','rm',net),flush=True)
    tags=docker('image','ls','--format','{{.Repository}}:{{.Tag}}').splitlines()
    for tag in tags:
        if tag == image or tag==project+':live' or re.fullmatch(project+r':started-[0-9a-f]{12}',tag):
            print('remove test tag',tag,flush=True)
            docker('image','rm',tag)
    inventory()

def write_settings(f,chosen):
    values = dict(YAARIAN_BACKEND_IMAGE=chosen, YAARIAN_PG_PORT='27560',YAARIAN_REDIS_PORT='27561',
                  PORT='27562',LIVEKIT_WEBHOOK_PORT='27563',LIVEKIT_API_KEY='tryout')
    for key in ['YAARIAN_DB_ADMIN_PASSWORD','YAARIAN_DB_PASSWORD','DISCOVERY_CURSOR_SECRET','LIVEKIT_API_SECRET']:
        values[key]=secrets.token_hex(32)
    data=(server/'server.env.example').read_text()
    for k,v in values.items():
        data,count=re.subn('^'+k+'=.*$',k+'='+v,data,flags=re.M)
        assert count==1
    f.write(data)
    f.flush()

def make_copy():
    script=(server/'yaarian.sh').read_text()
    script=script.replace('project=yaarian-server','project='+project)
    script=script.replace('-f "$dir/docker-compose.yml"',f'-f "{server}/docker-compose.yml" -f "{server}/docker-compose.try.yml"')
    script=script.replace('dk run --rm','dk run --name '+project+'-probe --rm')
    # Make each signal deterministic on the single process under review.
    for mode,hook in [('plain',None),('stop','  ask_database || fail "database_not_asked: the server'),('wait','  while ((SECONDS < deadline)); do')]:
        copy=script
        if hook:
            assert script.count(hook)==1
            copy=script.replace(hook,'  kill -KILL "$$"\n'+hook)
        (root/(mode+'.sh')).write_text(copy)

def state():
    view=docker('ps','-a','--filter','label=com.docker.compose.project='+project,
                '--format','{{.Names}} {{.Status}}')
    print(view,flush=True)
    assert view.count(project+'-backend')<=1
    return view

def command(*args,mode='plain',expected=0):
    cmd=['bash',str(root/(mode+'.sh')),settings.name,*args]
    r=sp.run(cmd,env=env,capture_output=True,text=True,timeout=240)
    out=r.stdout+r.stderr
    if args==('status',):
        expected=1 if 'not known' in out else 0
        out='\n'.join(line for line in out.splitlines() if line.startswith(('server:', 'chosen:', base+':',newer+':',late+':')) or 'not known' in line)
    print(mode,args,r.returncode,out,flush=True)
    assert r.returncode==expected
    return out

def compose(*args):
    return docker('compose','-p',project,'--env-file',settings.name,'-f',str(server/'docker-compose.yml'),
                  '-f',str(server/'docker-compose.try.yml'),*args)
def sql(statement):
    return compose('exec','-T','postgres','psql','-X','-At','-U','yaarian_server','-d','yaarian','-c',statement)
def files():
    return sql("SELECT filename FROM schema_migrations WHERE filename LIKE '%_review.sql' ORDER BY 1").splitlines()
def wait_file(file):
    for i in range(80):
        rows=files()
        if file in rows:
            print('applied',rows,flush=True)
            return
        time.sleep(.15)
    raise RuntimeError('migration not observed')
def verify(tag):
    actual=docker('inspect',project+'-backend-1','--format','{{.Image}} {{.State.Health.Status}}')
    assert actual==docker('image','inspect','yaarian-backend:'+tag,'--format','{{.Id}}')+' healthy'
    state()

def test():
    make_copy()
    write_settings(settings,project+':live')
    env['YAARIAN_SERVER_ENV']=settings.name
    docker('build','--network','none','--pull=false','-t',image,str(root/'image'))
    compose('up','-d','--wait','--pull','never','postgres','redis')
    command('deploy',base)
    command('deploy',newer,mode='stop',expected=-9)
    assert 'Exited' in state()
    command('deploy',newer)
    verify(newer)
    # Simulate connection loss just after compose up. The new process still migrates.
    command('deploy',late,mode='wait',expected=-9)
    wait_file('048_review.sql')
    initial=command('back',base,expected=1)
    assert '048_review.sql' in initial and '049_review.sql' not in initial
    assert files()==['048_review.sql']
    wait_file('049_review.sql')
    compose('stop','backend')
    assert 'Exited' in state()
    again=command('back',base,expected=1)
    for number in (48,49):
        assert f'0{number}_review.sql' in again and f'verify SELECT {number}' in again
        assert sql(f'SELECT {number}')==str(number)
    short=docker('image','ls','--format','{{.Tag}} {{.ID}}','yaarian-backend')
    ids=dict(row.split() for row in short.splitlines())
    assert re.fullmatch('[0-9a-f]{12}',ids[base])
    mark=project+':started-'+ids[base]
    print('mark',mark,flush=True)
    docker('tag','yaarian-backend:'+base,mark)
    docker('tag','yaarian-backend:'+base,project+':live')
    compose('up','-d','--wait','--pull','never')
    status=command('status')
    assert 'server: '+base in status and 'chosen: '+base in status
    assert base+': refused: migration_no_back' in status
    verify(base)
    assert files()==['048_review.sql','049_review.sql']
    print('real cases complete',flush=True)

inventory()
for port in range(27560,27564):
    with socket.socket() as s: s.bind(('127.0.0.1',port))
with NamedTemporaryFile(mode='w',dir=root) as settings:
    try: test()
    finally: cleanup()

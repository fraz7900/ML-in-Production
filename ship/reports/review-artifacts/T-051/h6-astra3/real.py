"""Run in this worktree only, via real.sh under the reviewer B slot."""
from pathlib import Path
from tempfile import NamedTemporaryFile
import subprocess as sp
import os, time, re, secrets, socket

root = Path(__file__).resolve().parent
server = Path("projects/yaarian/infra/server").resolve()
project = 'yaarian-set-rev12-a'
bad = 'h6-rev12-a-bad'
base, newer = 't051-h3a', 't051-h9a'
image = 'yaarian-backend:' + bad
yes = 'yaarian-backend:h6-rev12-a-yes'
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
    ours = [n for n in containers+nets+tags if n.startswith(project) or n in (image,yes)]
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
        if tag in (image,yes) or tag==project+':live' or re.fullmatch(project+r':started-[0-9a-f]{12}',tag):
            print('remove test tag',tag,flush=True)
            docker('image','rm',tag)
    inventory()

def write_settings(f,chosen):
    values = dict(YAARIAN_BACKEND_IMAGE=chosen, YAARIAN_PG_PORT='57560',YAARIAN_REDIS_PORT='57561',
                  PORT='57562',LIVEKIT_WEBHOOK_PORT='57563',LIVEKIT_API_KEY='tryout')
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
    for mode,hook in [('plain',None),('stop','  ask_database locked || fail'),('wait','  while ((SECONDS < deadline)); do')]:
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

def command(*args,mode='plain',expected=0, concurrent=False):
    cmd=['bash',str(root/(mode+'.sh')),settings.name,*args]
    print(mode,args,flush=True)
    child=sp.Popen(cmd,env=env,stdout=sp.PIPE,stderr=sp.STDOUT,text=True)
    if concurrent:
        try:
            for i in range(200):
                if child.poll() is not None: raise RuntimeError('first deploy ended too soon')
                if docker('ps','--filter','name='+project+'-backend-1','--format','{{.Names}}')==project+'-backend-1':
                    break
                time.sleep(.1)
            else: raise RuntimeError('first deploy never started')
            out=command('back',base,expected=1)
            assert 'another_is_running' in out
        finally:
            child.wait(timeout=180)
    out=child.communicate(timeout=240)[0]
    if args==('status',):
        if 'not known' in out:
            expected=1
        print(child.returncode,[line for line in out.splitlines() if line.startswith(('server:', 'chosen:', base+':',newer+':')) or 'not known' in line],flush=True)
    else:
        print(child.returncode,out,flush=True)
    assert child.returncode==expected
    return out

def check_created():
    # A manual start of a compatible migration. Then model the end of a
    # manual replacement cut at create and the next one cut after tag.
    docker('build','--network','none','--pull=false','-t',yes,str(root/'yes'))
    def compose(*args):
        docker('compose','-p',project,'--env-file',settings.name,'-f',str(server/'docker-compose.yml'),
               '-f',str(server/'docker-compose.try.yml'),*args)
    compose('stop','backend')
    docker('tag',yes,project+':live')
    compose('up','-d','--wait','--no-deps','--pull','never','backend')
    compose('stop','backend')
    compose('up','--no-start','--no-deps','--force-recreate','--pull','never','backend')
    docker('tag','yaarian-backend:'+base,project+':live')
    assert 'Created' in state()
    before=command('status')
    assert base+': back' in before
    command('back',base)
    state()
    after=command('status')
    print('1305 same tag now refused:',base+': refused: migration_unknown: 048_review.sql' in after,flush=True)
    assert base+': refused: migration_unknown: 048_review.sql' not in after

def test():
    make_copy()
    write_settings(settings,project+':live')
    env['YAARIAN_SERVER_ENV']=settings.name
    docker('compose','-p',project,'--env-file',settings.name,'-f',str(server/'docker-compose.yml'),
           '-f',str(server/'docker-compose.try.yml'),'up','-d','--wait','--pull','never','postgres','redis')
    state()
    # Only retry the remaining trials. The first run already tested the
    # concurrent command, ordinary deploy/back and the failed image.
    command('deploy',base)
    state()
    for mode,verb,tag in [('stop','deploy',newer),('wait','back',base)]:
        command(verb,tag,mode=mode,expected=-9)
        state()
        status=command('status')
        assert ('server: not running' if mode=='stop' else 'server: '+tag) in status
        command(verb,tag)
        state()
        actual=docker('inspect',project+'-backend-1','--format','{{.Image}} {{.State.Health.Status}}')
        assert actual==docker('image','inspect','yaarian-backend:'+tag,'--format','{{.Id}}')+' healthy'
    print('real cases complete',flush=True)
    check_created()

inventory()
for port in range(57560,57564):
    with socket.socket() as s: s.bind(('127.0.0.1',port))
with NamedTemporaryFile(mode='w',dir=root) as settings:
    try: test()
    finally: cleanup()

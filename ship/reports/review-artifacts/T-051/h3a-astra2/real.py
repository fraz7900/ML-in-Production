"""Run from worktree root with flock. Real disposable credentials outside the copied project."""
import os,pty,subprocess,re,select,socket,time,sys,shutil
from pathlib import Path
s=Path(__file__).resolve().parent
src=Path('projects/yaarian').resolve()
art=Path('/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051')
project='yaarian-set-rev2-a'
env=s/'server.env'
cwd=s/'copy/projects/yaarian'
cwd.mkdir(parents=True,exist_ok=True)
if not (cwd/'infra').exists(): (cwd/'infra').symlink_to(s/'umask')
readme=(src/'infra/server/README.md').read_text()
fn=readme.splitlines()[11].replace('yaarian-server',project).replace('<file>',str(env))
bad=dict(os.environ,YAARIAN_PG_PORT='15432',YAARIAN_REDIS_PORT='16379',YAARIAN_DB_PASSWORD='other',YAARIAN_BACKEND_IMAGE='noimage',COMPOSE_PROJECT_NAME='other',DATABASE_URL='ignored',REDIS_URL='ignored',YAARIAN_DB_ADMIN_PASSWORD='other',PORT='7777')
def rand(): return subprocess.check_output(['openssl','rand','-hex','32'],text=True).strip()
secret=[]
def save(name,out):
    for value in secret:
        out=out.replace(value,'***').replace(value[:12],'***')
    out=re.sub(r'[0-9a-f]{32,}', '[hex]',out)
    (s/(name+'.txt')).write_text(out)
    print(name,out[-260:],flush=True)
def shell(cmd): return ['bash','-c',fn+'\n'+cmd]
def call(name,cmd,folder=cwd,environment=bad,timeout=95):
    try:
        r=subprocess.run(cmd,cwd=folder,env=environment,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=timeout)
        save(name,r.stdout+'\nexit '+str(r.returncode))
        return r.stdout
    except subprocess.TimeoutExpired as e:
        save(name,(e.stdout or b'').decode()+'\ntimeout')
        return ''
def server(name,cmd,timeout=95): return call(name,shell('server '+cmd),timeout=timeout)
def term(name,cmd,prompts):
    pid,fd=pty.fork()
    if pid==0:
        os.chdir(cwd)
        os.execvpe('bash',shell(cmd),bad)
    out=b''
    until=time.time()+35
    while time.time()<until:
        if not select.select([fd],[],[],1)[0]: continue
        try: block=os.read(fd,65536)
        except OSError: break
        if not block: break
        out+=block
        if prompts and prompts[0][0] in out:
            os.write(fd,prompts.pop(0)[1]+b'\r')
    os.close(fd)
    code=os.waitpid(pid,0)[1]
    save(name,out.decode(errors='replace')+'\nexit '+str(code)+' prompts remaining '+str(len(prompts)))
    assert not prompts and not code
def setpass(value):
    env.write_text(re.sub('(?m)^YAARIAN_DB_PASSWORD=.*','YAARIAN_DB_PASSWORD='+value,env.read_text()))
def healthy(name):
    server(name,"ps -a --format '{{.Service}} {{.Status}}'")
    call(name+'-health',['docker','inspect','-f','{{json .State.Health}}',project+'-postgres-1'])
def setup():
    for n in range(28529,28533):
        with socket.socket() as sock: sock.bind(('127.0.0.1',n))
    assert not subprocess.check_output(['docker','ps','-aq','--filter','label=com.docker.compose.project='+project])
    volumes=subprocess.check_output(['docker','volume','ls','-q','--filter','name='+project+'_postgres_data']).decode().split()
    assert volumes==([project+'_postgres_data'] if 'resume' in sys.argv else [])
    subprocess.run(['install','-m','600','infra/server/server.env.example',env],cwd=src,check=True)
    text=env.read_text()
    for key,val in dict(YAARIAN_BACKEND_IMAGE='yaarian-backend:t051-h3a',YAARIAN_DB_ADMIN_PASSWORD=rand(),YAARIAN_DB_PASSWORD=rand(),YAARIAN_PG_PORT='28529',YAARIAN_REDIS_PORT='28530',PORT='28531',LIVEKIT_WEBHOOK_PORT='28532',DISCOVERY_CURSOR_SECRET=rand(),LIVEKIT_API_KEY='review',LIVEKIT_API_SECRET=rand()).items():
        if len(val)==64: secret.append(val)
        text=re.sub('(?m)^'+key+'=.*',key+'='+val,text)
    env.write_text(text)
    assert env.stat().st_mode & 0o777==0o600
def start():
    call('first',['bash',s/'first-start.sh'],s,os.environ)
    healthy('broken-init')
    server('errorlog','logs postgres backend')
    call('second',['bash',s/'second-start.sh'],s,os.environ)
    healthy('after-chmod')
    call('config-old',['bash',s/'config-probes.sh'],s,os.environ)
    (s/'odd.env').write_text('')
    cfg=subprocess.check_output(shell('server config --format json'),env=bad,cwd=cwd,text=True)
    import json
    data=json.loads(cfg)
    pg=data['services']['postgres']
    backend=data['services']['backend']
    assert data['name']==project and pg['environment']['POSTGRES_PASSWORD']==secret[0]
    assert backend['environment']['DATABASE_URL']==f'postgresql://yaarian_server:{secret[1]}@127.0.0.1:28529/yaarian'
    assert backend['environment']['REDIS_URL']=='redis://127.0.0.1:28530'
    assert backend['image']=='yaarian-backend:t051-h3a' and backend['pull_policy']=='never'
    save('config-new','shell conflicts ignored: image, project, passwords, ports and URLs. pull_policy never')
    (cwd/'infra/server/init-role.sql').chmod(0o644)
    term('repair','server exec postgres psql -U postgres -f /docker-entrypoint-initdb.d/init-role.sql',[])
    server('start','up -d --wait --pull never')
    healthy('repaired')
    term('staff','server exec -e STAFF_NAME=s1 backend node dist/staff/main.js',[(b'q leave',b'q')])
    term('erase','server exec backend node dist/safety/erase/main.js check',[])
    before=server('quiet-before','logs postgres')
    time.sleep(12)
    after=server('quiet-after','logs postgres')
    assert before==after
    call('846',['bash',art/'F-T-051-846.sh'],cwd,dict(os.environ,YAARIAN_SERVER_ENV=str(env),COMPOSE_PROJECT_NAME=project))
    call('leaks',['bash',s/'leaks.sh'],s,os.environ)
    time.sleep(12)
    rotation()
def resume():
    server('resume','up -d --wait --pull never postgres redis')
    for user,value in [('postgres',secret[0]),('yaarian_server',secret[1])]:
        term('reset-'+user,"server exec postgres psql -U postgres -c '\\password "+user+"'",[(b'password for user',value.encode()),(b'again',value.encode())])
    server('before-rotation','up -d --wait --pull never')
    rotation()
def rotation():
    new=rand()
    secret.append(new)
    term('password',r"server exec postgres psql -U postgres -c '\password yaarian_server'",[(b'password for user',new.encode()),(b'again',new.encode())])
    setpass(new)
    server('rotated','up -d --wait --pull never')
    healthy('after-rotation')
    server('restart','restart postgres')
    time.sleep(12)
    healthy('after-restart')
    call('ready',['curl','-sS','-o','/dev/null','-w','%{http_code}','http://127.0.0.1:28531/readyz'])
    call('restarts',['bash',s/'restarts.sh'],s,os.environ,240)
    (s/'changed.env').write_text('')
    setpass(rand())
    server('file-only','up -d --wait --pull never',30)
    healthy('wrong-password')
    server('wrong-logs','logs postgres backend --tail 8')
    setpass(new)
    server('restored','up -d --wait --pull never')
    call('slow',['bash',s/'slow-stop.sh'],s,os.environ,120)
setup()
try:
    if 'resume' in sys.argv: resume()
    else: start()
finally:
    server('down','down')
    for filename in [env,s/'odd.env',s/'changed.env']:
        if filename.exists(): filename.write_text('')

"""Use only the in-memory review project. No secret saved after shutdown."""
import probe, os, secrets, re, time, subprocess, socket
from pathlib import Path
project='yaarian-set-rev7-a'
base=Path('projects/yaarian/infra/server').resolve()
settings=probe.root/'temporary.env'
env=dict(PATH=os.environ['PATH'],HOME=os.environ['HOME'],YAARIAN_SERVER_ENV=str(settings))
def docker(*args,ok=True):
    p=subprocess.run(['docker',*args],capture_output=True,env=env,timeout=110,text=True)
    if ok and p.returncode: raise RuntimeError((args[0],args[-1],p.returncode))
    return p.stdout.strip()
def compose(*args):
    return docker('compose','-p',project,'--env-file',str(settings),'-f',str(base/'docker-compose.yml'),'-f',str(base/'docker-compose.try.yml'),*args)
def check(state):
    probe.calls.clear()
    e=probe.env()
    e.update(PATH=env['PATH'],HOME=env['HOME'],YAARIAN_LOOK_PORT='57874')
    p=subprocess.run(['bash',probe.source,probe.file],env=probe.save(e),capture_output=True,timeout=48,text=True)
    print(state,p.returncode,[s for s in p.stdout.splitlines() if 'not ok' in s],sorted(x[2] for x in probe.calls),len(p.stderr))
    return p.returncode
def inspect():
    return docker('inspect','-f','{{.State.Status}} {{.State.Health.Status}} {{.RestartCount}}',project+'-backend-1')
def recover():
    for _ in range(40):
        s=inspect()
        if s.startswith('running healthy '):
            print('backend',s)
            return
        time.sleep(1)
    raise RuntimeError('health')
probe.start()
for port in range(57872,57876):
    with socket.socket() as s: s.bind(('127.0.0.1',port))
assert not docker('ps','-a','-q','--filter','label=com.docker.compose.project='+project)
assert not docker('network','ls','-q','--filter','label=com.docker.compose.project='+project)
values=dict(YAARIAN_BACKEND_IMAGE='yaarian-backend:t051-h9a',YAARIAN_PG_PORT='57872',YAARIAN_REDIS_PORT='57873',PORT='57874',LIVEKIT_WEBHOOK_PORT='57875',LIVEKIT_API_KEY='tryout')
for key in ['YAARIAN_DB_ADMIN_PASSWORD','YAARIAN_DB_PASSWORD','DISCOVERY_CURSOR_SECRET','LIVEKIT_API_SECRET']: values[key]=secrets.token_hex(24)
text=(base/'server.env.example').read_text()
for key,v in values.items():
    text,n=re.subn('^'+key+'=.*$',key+'='+v,text,flags=re.M)
    assert n==1
with settings.open('w') as f:
    os.fchmod(f.fileno(),0o600)
    f.write(text)
try:
    compose('up','-d','--wait','--wait-timeout','60','--pull','never')
    assert check('healthy')==0
    assert sorted(x[2] for x in probe.calls)==['/erasing','/urgent','/well']
    lock=subprocess.Popen(['docker','exec','-i',project+'-postgres-1','psql','-X','-Atq','-v','ON_ERROR_STOP=1','-U','yaarian_server','-d','yaarian'],
        env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
    try:
        lock.stdin.write("BEGIN; SET LOCAL idle_in_transaction_session_timeout='20s'; LOCK TABLE reports IN ACCESS EXCLUSIVE MODE; SELECT 1;\n")
        lock.stdin.flush()
        assert lock.stdout.readline().strip()=='1'
        assert check('report table unavailable')==1
        assert '/urgent' not in [x[2] for x in probe.calls]
    finally:
        lock.communicate('ROLLBACK;\n',timeout=8)
    docker('pause',project+'-redis-1')
    try:
        assert check('paused redis')==1
        assert '/well' not in [x[2] for x in probe.calls]
    finally:
        docker('unpause',project+'-redis-1')
    print('remaining container checks',sum('waiting.js' in l or 'erase/main.js' in l for l in docker('top',project+'-backend-1').splitlines()))
finally:
    try:
        compose('down')
        print('down complete')
    finally: settings.write_text('')

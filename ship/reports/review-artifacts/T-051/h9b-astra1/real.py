"""Use only the in-memory review project. No secret saved after shutdown."""
import probe, os, secrets, re, time, subprocess, socket
from pathlib import Path
project='yaarian-set-rev5-a'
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
    e.update(PATH=env['PATH'],HOME=env['HOME'],YAARIAN_LOOK_PORT='57704')
    p=subprocess.run(['bash',probe.source],env=e,capture_output=True,timeout=48,text=True)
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
for port in range(57702,57706):
    with socket.socket() as s: s.bind(('127.0.0.1',port))
assert not docker('ps','-a','-q','--filter','label=com.docker.compose.project='+project)
assert not docker('network','ls','-q','--filter','label=com.docker.compose.project='+project)
values=dict(YAARIAN_BACKEND_IMAGE='yaarian-backend:t051-h9a',YAARIAN_PG_PORT='57702',YAARIAN_REDIS_PORT='57703',PORT='57704',LIVEKIT_WEBHOOK_PORT='57705',LIVEKIT_API_KEY='tryout')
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
    check('healthy')
    compose('restart','backend')
    recover()
    check('ordinary restart')
    docker('exec',project+'-backend-1','sh','-c','kill -TERM 1',ok=False)
    time.sleep(2)
    recover()
    check('after SIGTERM')
    compose('stop','postgres')
    check('postgres stopped')
finally:
    try:
        compose('down')
        print('down complete')
    finally: settings.write_text('')


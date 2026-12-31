from pathlib import Path
import os, subprocess as sp, re, time, socket
D=Path(__file__).resolve().parent
Y=D.parents[1]/'projects/yaarian'
B=Y/'services/backend'
S=Y/'infra/server'
os.umask(0o077)
os.chdir(Y)
env={'HOME':str(D),'PATH':os.environ['PATH']}
def run(args,code=0,environment=env,where=Y,timeout=100,stdin=None):
    p=sp.run(args,capture_output=True,text=True,env=environment,cwd=where,timeout=timeout,input=stdin)
    if p.returncode!=code:
        print('Unexpected exit',p.returncode,'from',args[0],flush=True)
        for word in ['permission denied','Cannot connect','not found','in use','unhealthy','not running','no such image','No such image','is not running','failed to solve','timeout','syntax error','not available','does not exist','no matching','address already','denied','read-only']:
            if word in p.stderr: print(word)
        raise RuntimeError('unexpected exit')
    return p.stdout
def secret():
    return run(['openssl','rand','-hex','32']).strip()
project='yaarian-guide-rev2-a-h14'
f=D/'server.env'
settings=dict(YAARIAN_BACKEND_IMAGE='yaarian-backend:t051-h9a',YAARIAN_PG_PORT='27820',YAARIAN_REDIS_PORT='27821',PORT='27822',LIVEKIT_WEBHOOK_PORT='27823')
for key in ['YAARIAN_DB_PASSWORD','YAARIAN_DB_ADMIN_PASSWORD','DISCOVERY_CURSOR_SECRET','LIVEKIT_API_KEY','LIVEKIT_API_SECRET']:
    settings[key]=secret()
def save():
    data=(S/'server.env.example').read_text()
    for key,value in settings.items():
        data,n=re.subn('^'+key+'=.*$',key+'='+value,data,flags=re.M)
        if not n: data+='\n'+key+'='+value+'\n'
    f.write_text(data)
save()
compose=['docker','compose','-p',project,'--env-file',str(f),'-f',str(S/'docker-compose.yml'),'-f',str(S/'docker-compose.try.yml')]
serverenv=dict(env,YAARIAN_SERVER_ENV=str(f))
def server(*args,code=0,stdin=None):
    return run(compose+list(args),code,serverenv,stdin=stdin)
def preflight(ports):
    assert not run(['docker','ps','-aq','--filter','label=com.docker.compose.project='+project])
    for port in ports:
        with socket.socket() as probe:
            probe.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
            probe.bind(('127.0.0.1',port))
            probe.listen()
def start():
    server('up','-d','--wait','--pull','never','postgres','redis')
    print('postgres redis ready',flush=True)
def cleanup():
    server('down')
    assert not run(['docker','ps','-aq','--filter','label=com.docker.compose.project='+project])
    assert not run(['docker','network','ls','-q','--filter','label=com.docker.compose.project='+project])
    assert not run(['docker','volume','ls','-q','--filter','label=com.docker.compose.project='+project])
    print('set gone',flush=True)

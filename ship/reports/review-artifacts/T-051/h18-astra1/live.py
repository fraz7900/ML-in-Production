import os, secrets, re, socket, subprocess, pty, select, termios, time, threading, http.server
from pathlib import Path
os.umask(0o077)
here = Path(__file__).resolve().parent
y = here.parents[1]/'projects/yaarian'
infra = y/'infra/server'
project = 'yaarian-small-rev-a-'+secrets.token_hex(4)
image = 'yaarian-backend:h18-rev-a-'+project[-8:]
env = {k:v for k,v in os.environ.items() if k in ('HOME','PATH','TERM') or k.startswith('DOCKER_')}
env['TERM']='xterm'
folder=here/project
folder.mkdir()
env['HOME']=str(folder)
cfg=folder/'server.env'
env['YAARIAN_SERVER_ENV']=str(cfg)
logfile=folder/'observations.txt'
def record(*words):
    print(*words,flush=True)
    with logfile.open('a') as f: print(*words,file=f)
def run(args,stdin='',allowed=(0,),limit=60):
    p=subprocess.run(args,input=stdin,capture_output=True,text=True,env=env,timeout=limit)
    if p.returncode not in allowed:
        record('failed',args[0:2],p.returncode)
        if 'psql' in args or 'build' in args: record(p.stderr[-500:])
        raise RuntimeError('unexpected exit')
    return p.returncode,(p.stdout+p.stderr).strip()
compose=['docker','compose','--env-file',str(cfg),'-p',project,'-f',str(infra/'docker-compose.yml'),'-f',str(infra/'docker-compose.try.yml')]
def server(*args,**kwargs): return run(compose+list(args),**kwargs)
def sql(query):
    return server('exec','-T','postgres','psql','-XAtq','-v','ON_ERROR_STOP=1','-U','yaarian_server','-d','yaarian',stdin=query)[1]
calls=[]
class Callback(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        calls.append(self.path)
        self.send_response(204)
        self.end_headers()
    def log_message(self,*args): pass
def look(redis=True,urgent=False):
    calls.clear()
    code,out=run(['bash',str(folder/'look.sh'),str(folder/'look.env')],allowed=(0,1))
    record('look',code,sorted(out.splitlines()),sorted(calls))
    for word,ok in [('postgres',True),('redis',redis),('ready',redis),('urgent',urgent),('erasing',True)]:
        assert word+(' ok' if ok else ' not ok') in out.splitlines()
    assert ('/urgent' in calls)==urgent and '/erasing' in calls
    if not redis: assert code==1 and '/well' not in calls
def waiting(n,m):
    code,out=server('exec','-T','backend','timeout','-k','2','12','node','dist/staff/waiting.js',allowed=(0,1,2))
    record('waiting',code,out)
    expected=f"urgent_unopened={n} oldest_hours={'0' if n else 'none'} about_reader={m} result={'waiting' if n else 'ok'}"
    assert code==int(n>0) and out==expected
def check():
    code,out=server('exec','-T','backend','timeout','-k','2','10','node','dist/safety/erase/main.js','check')
    record('erase',code,out.splitlines()[0],out.splitlines()[-1])
    assert 'waiting_for_clock=false' in out and out.endswith('result=ok')
def menu(second=False):
    master,slave=pty.openpty()
    termios.tcsetwinsize(slave,(50,130))
    flags=['-e','STAFF_NAME=s2','-e','STAFF_ACCOUNT='+alternate] if second else ['-e','STAFF_NAME=s1']
    p=subprocess.Popen(compose+['exec',*flags,'backend','node','dist/staff/main.js'],env=env,stdin=slave,stdout=slave,stderr=slave)
    os.close(slave)
    def prompt(word,key):
        buf=b''
        while word.encode() not in buf:
            if not select.select([master],[],[],8)[0]:
                record('timeout',word,buf[-120:])
                raise RuntimeError('prompt')
            buf+=os.read(master,8192)
        record('prompt',word,'key',key)
        os.write(master,(key+'\r').encode())
    try:
        prompt('> ','1')
        prompt('Number to open, n next, p previous, b back: ','2' if second else '1')
        if not second:
            prompt('m more reports (1), b back: ','m')
            prompt('b back: ','b')
        else:
            prompt('b back: ','b')
        prompt('Number to open, n next, p previous, b back: ','b')
        prompt('> ','q')
        assert p.wait(10)==0
    finally:
        os.close(master)
        if p.poll() is None: p.terminate(); p.wait(10)
def opaque(prefix): return prefix+'_'+secrets.token_urlsafe(18)
reader,alternate,reporter,target=[opaque('acct') for _ in range(4)]
def report(person):
    sql(f"""INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until)
    VALUES ('{opaque("rpt")}','{reporter}','{person}','profile','minor_safety',now(),now()+interval '30 days');""")
def trial():
    server('up','-d','--wait','--wait-timeout','100','--pull','never',limit=130)
    for who,handle in zip((reader,alternate,reporter,target),('river','forest','field','tree')):
        sql(f"INSERT INTO accounts (id, handle, terms_version, declared_adult, interests) VALUES ('{who}','{handle}','2026-12-16',true,'{{music}}');")
    waiting(0,0)
    look(urgent=True)
    report(target)
    report(target)
    report(reader)
    waiting(2,1)
    look()
    server('stop','redis')
    waiting(2,1)
    check()
    look(False)
    menu()
    opened=sql("SELECT count(*) FILTER (WHERE opened_at IS NOT NULL), count(*) FROM reports;")
    record('opened | total',opened)
    assert opened=='2|3'
    waiting(0,1)
    look(False)
    menu(True)
    waiting(0,0)
    check()
    look(False,True)
    server('start','redis')
    time.sleep(4)
    look(True,True)
    server('stop','backend')
    for name,args in [('waiting',['dist/staff/waiting.js']),('erase',['dist/safety/erase/main.js','check'])]:
        code,out=server('exec','-T','backend','node',*args,allowed=(1,))
        record('backend stopped',name,code,out)
        assert 'service "backend" is not running' in out
record(project,image)
for port in range(27890,27895):
    with socket.socket() as sock: sock.bind(('127.0.0.1',port))
httpd=http.server.HTTPServer(('127.0.0.1',27894),Callback)
threading.Thread(target=httpd.serve_forever,daemon=True).start()
settings=(infra/'server.env.example').read_text()
for key,val in dict(YAARIAN_BACKEND_IMAGE=image,YAARIAN_DB_ADMIN_PASSWORD=secrets.token_hex(24),YAARIAN_DB_PASSWORD=secrets.token_hex(24),YAARIAN_PG_PORT=27890,YAARIAN_REDIS_PORT=27891,PORT=27892,LIVEKIT_WEBHOOK_PORT=27893,DISCOVERY_CURSOR_SECRET=secrets.token_hex(24),LIVEKIT_API_KEY='tryout',LIVEKIT_API_SECRET=secrets.token_hex(24)).items():
    settings,n=re.subn('^'+key+'=.*$',key+'='+str(val),settings,flags=re.M)
    assert n==1
(folder/'look.env').write_text(f'YAARIAN_LOOK_PROJECT={project}\nYAARIAN_LOOK_PORT=27892\n'+''.join(f'YAARIAN_LOOK_{name.upper()}_URL=http://127.0.0.1:27894/{name}\n' for name in ['well','urgent','erasing']))
(folder/'look.sh').write_text((infra/'look.sh').read_text().replace('/run/lock/',str(folder)+'/'))
cfg.write_text(settings+f'\nSTAFF_ACCOUNT={reader}\n')
try:
    run(['docker','build','--network','none','--pull=false','-f',str(here/'Dockerfile'),'-t',image,str(y/'services/backend/dist')],limit=120)
    try:
        trial()
    finally:
        server('down',limit=120)
        run(['docker','image','rm',image])
        record('cleaned',project,image)
finally:
    cfg.write_text('')
    httpd.shutdown()
record('PASS')

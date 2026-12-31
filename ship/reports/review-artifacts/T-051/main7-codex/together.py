import os, re, ssl, socket, subprocess, secrets, threading, time, http.client
from collections import Counter
from http.server import HTTPServer, BaseHTTPRequestHandler
from pathlib import Path

work = Path(__file__).resolve().parent
src = work.parents[1]/'projects/yaarian/infra/server'
project = 'yaarian-main7-astra'
door = project+'-door'
host = '127.0.0.1'
domain = 'main7.test'
os.umask(0o077)
env = dict(PATH=os.environ['PATH'], HOME=str(work), YAARIAN_SERVER_ENV=str(work/'server.env'))
def run(*args, data=None, expect=0):
    result = subprocess.run(args, input=data, text=True, capture_output=True, env=env, cwd=work)
    if result.returncode != expect:
        print(args[0:3], 'exit', result.returncode, flush=True)
        if args[0]=='bash': print(result.stdout, result.stderr)
        raise RuntimeError('command failed')
    return result.stdout.strip()

for name in [project, door]:
    for op in [['ps','-aq'],['network','ls','-q']]:
        assert not run('docker',*op,'--filter','label=com.docker.compose.project='+name)
assert not run('docker','image','ls','-q',project)
images = {tag:run('docker','image','inspect','-f','{{.Id}}','yaarian-backend:'+tag)
          for tag in ['main7-a','main7-b']}
assert len(set(images.values()))==2
for port in range(27930,27937):
    with socket.socket() as s: s.bind((host,port))

def write(name,text):
    (work/name).write_text(text)
def settings(name, values):
    write(name, ''.join(f'{k}={v}\n' for k,v in values.items()))
server = (src/'server.env.example').read_text()
values = dict(YAARIAN_BACKEND_IMAGE=project+':live',YAARIAN_PG_PORT=27930,YAARIAN_REDIS_PORT=27931,
              PORT=27932,LIVEKIT_WEBHOOK_PORT=27933,LIVEKIT_API_KEY='tryout')
for key in ['YAARIAN_DB_ADMIN_PASSWORD','YAARIAN_DB_PASSWORD','DISCOVERY_CURSOR_SECRET','LIVEKIT_API_SECRET']:
    values[key]=secrets.token_hex(32)
for k,v in values.items():
    server,n = re.subn('^'+k+'=.*$',f'{k}={v}',server,flags=re.M)
    assert n==1
write('server.env',server)
settings('door.env',dict(DOOR_DOMAIN=domain,DOOR_BIND=host,DOOR_HTTP_PORT=27934,DOOR_HTTPS_PORT=27935,
        DOOR_TLS='tls internal',DOOR_SERVER_PORT=27932,DOOR_PULL_POLICY='never'))
write('memory.yml','''services:
  door:
    volumes: !override
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - type: tmpfs
        target: /data
volumes: !reset {}
''')
parts=['well','urgent','erasing']
settings('look.env',dict(YAARIAN_LOOK_PROJECT=project,YAARIAN_LOOK_PORT=27932,
    **{'YAARIAN_LOOK_'+p.upper()+'_URL':'http://127.0.0.1:27936/'+p for p in parts}))
base = src/'docker-compose.yml'
memory = src/'docker-compose.try.yml'
version=(src/'yaarian.sh').read_text().replace('project=yaarian-server','project='+project)
version=version.replace('lock_dir=/run/lock','lock_dir='+str(work))
version=version.replace(' -f "$dir/docker-compose.yml"',f' -f "{base}" -f "{memory}"')
version=version.replace(' yaarian-backend) ||',' --filter "reference=yaarian-backend:main7-[ab]") ||')
assert 'tags=$(dk image ls' in version and ' yaarian-backend) ||' not in version
write('yaarian.sh',version)
write('look.sh',(src/'look.sh').read_text().replace('/run/lock/',str(work)+'/'))
def srv(*args,**opts):
    return run('docker','compose','-p',project,'--env-file','server.env','-f',base,'-f',memory,*args,**opts)
def front(*args):
    return run('docker','compose','-p',door,'--env-file','door.env','-f',src/'front-door/docker-compose.yml','-f','memory.yml',*args)
def sql(query):
    return srv('exec','-T','postgres','psql','-XAtq','-v','ON_ERROR_STOP=1','-U','yaarian_server','-d','yaarian',data=query)
def choose(*args):
    out=run('bash','yaarian.sh',work/'server.env',*args)
    print(*args,'exit 0',out,flush=True)
    return out

calls=[]
class Sink(BaseHTTPRequestHandler):
    def do_GET(self):
        calls.append(self.path[1:])
        self.send_response(204)
        self.end_headers()
    def log_message(self,*args): pass
sink=HTTPServer((host,27936),Sink)
threading.Thread(target=sink.serve_forever,daemon=True).start()
def look(down=False):
    calls.clear()
    result=run('bash','look.sh','look.env',expect=int(down))
    print('look exit',int(down),result.replace('\n',', '),'callbacks',sorted(calls),flush=True)
    assert sorted(calls)==([] if down else sorted(parts))
    if down:
        assert all(k+' not ok' in result.splitlines() for k in ('ready','backend','postgres','redis','urgent','erasing'))
    else:
        assert len(result.splitlines())==13 and 'not ok' not in result

def open_door():
    global tls
    front('up','-d','--pull','never')
    for i in range(50):
        try:
            cert=front('exec','-T','door','cat','/data/caddy/pki/authorities/local/root.crt')
            tls=ssl.create_default_context(cadata=cert+'\n')
            if phone()==200: return
        except RuntimeError: pass
        time.sleep(.2)
    raise RuntimeError('door not ready')
def phone(path='/healthz'):
    conn=http.client.HTTPConnection(host,27935,timeout=3)
    try:
        conn.connect()
        conn.sock=tls.wrap_socket(conn.sock,server_hostname=domain)
        conn.request('GET',path,headers={'Host':domain+':27935','Client-Version':'1.0.0'})
        resp=conn.getresponse()
        body=resp.read()
        if resp.status==200 and (not body or (path=='/healthz' and body!=b'{"ok":true}')): return -1
        return resp.status
    except (OSError,http.client.HTTPException): return 0
    finally: conn.close()

ids=[]
def check(tag, restart=False):
    status=choose('status')
    assert 'server: '+tag+' ' in status and 'chosen: '+tag+' ' in status
    assert 'healthy yes, ready yes' in status and all(k+': deploy' in status for k in images)
    cid=srv('ps','-q','backend')
    assert run('docker','inspect','-f','{{.Image}}',cid)==images[tag]
    request=[phone(),phone('/v1/catalog')]
    row=sql("SELECT to_regclass('main7_probe') IS NOT NULL;") if restart else sql("SELECT count(*) FROM main7_probe WHERE id=7;")
    print('backend',cid[:12],'health/catalog',request,'probe table exists' if restart else 'matching rows',row,flush=True)
    assert request==[200,200] and (restart or row=='1')
    if not restart: assert cid not in ids
    ids.append(cid)
    look()

def change(action,tag):
    samples=[]
    done=threading.Event()
    def poll():
        while not done.is_set():
            samples.append((time.monotonic(),phone()))
            done.wait(.15)
    thread=threading.Thread(target=poll)
    thread.start()
    try:
        assert 'ready: '+tag in choose(action,tag)
    finally:
        done.set()
        thread.join()
        samples.append((time.monotonic(),phone()))
        bad=[i for i,(_,code) in enumerate(samples) if code!=200]
        gap=samples[bad[-1]+1][0]-samples[bad[0]][0] if bad and bad[-1]+1<len(samples) else None
        print('phone',Counter(code for _,code in samples),'first miss to next sustained success seconds',gap,flush=True)
    assert samples[0][1]==samples[-1][1]==200
    assert all(code in (200,502) for _,code in samples)
    check(tag)

try:
    srv('up','-d','--wait','--pull','never','postgres','redis')
    assert 'ready: main7-a' in choose('deploy','main7-a')
    open_door()
    sql('CREATE TABLE main7_probe(id int PRIMARY KEY); INSERT INTO main7_probe VALUES (7);')
    check('main7-a')
    change('deploy','main7-b')
    change('back','main7-a')
    front('stop')
    assert phone()==0
    print('door stopped, no connection')
    look()
    srv('stop')
    assert not srv('ps','-q','--status','running')
    print('set stopped, manual diagnostic only')
    look(down=True)
    srv('up','-d','--wait','--pull','never')
    open_door()
    check('main7-a',restart=True)
finally:
    sink.shutdown()
    sink.server_close()
    try: front('down')
    finally: srv('down')
    for tag in run('docker','image','ls',project,'--format','{{.Tag}}').splitlines():
        ref=project+':'+tag
        assert tag in ['live']+['started-'+i[7:19] for i in images.values()]
        assert run('docker','image','inspect','-f','{{.Id}}',ref) in images.values()
        run('docker','image','rm',ref)
    print('removed both sets and own command tags')

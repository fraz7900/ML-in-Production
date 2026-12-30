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
    import signal
    target=project+'-backend-1'
    watcher=r"""
const fs = require('node:fs')
let stopped = 0, started = Date.now()
let poll = setInterval(() => {
  let elapsed = Date.now() - started
  if (elapsed > 23000) {console.log('watch timeout'); process.exit(1)}
  for (const name of fs.readdirSync('/proc')) {
    if (!/^[0-9]+$/.test(name)) continue
    let pid = Number(name)
    if (pid <= 1 || pid === process.pid) continue
    try {
      const args = fs.readFileSync('/proc/'+name+'/cmdline').toString().split('\0')
      if (!stopped && args[0]==='node' && args[1]==='dist/staff/waiting.js') {
        process.kill(pid,'SIGSTOP')
        stopped=pid
        console.log('stopped')
      }
    } catch {}
  }
  if (stopped && !fs.existsSync('/proc/'+stopped)) {
    console.log('gone after ms from watcher start',elapsed)
    process.exit(0)
  }
},20)
console.log('watching')
"""
    watch=subprocess.Popen(['docker','exec',target,'node','-e',watcher],env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
    assert watch.stdout.readline().strip()=='watching'
    e=probe.env()
    e.update(PATH=env['PATH'],HOME=env['HOME'],YAARIAN_LOOK_PORT='57704')
    p=subprocess.Popen(['bash',probe.source],env=e,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    assert watch.stdout.readline().strip()=='stopped'
    print('stopped waiting.js, killing host job only')
    p.kill()
    p.wait()
    print('calls at kill',sorted(x[2] for x in probe.calls))
    print('second job',check('lock while inner command stopped'))
    print(watch.communicate(timeout=27)[0],watch.returncode)
    p.communicate(timeout=35)
    print('calls after host exit',sorted(x[2] for x in probe.calls))
    check('after inner timeout')

finally:
    try:
        compose('down')
        print('down complete')
    finally: settings.write_text('')



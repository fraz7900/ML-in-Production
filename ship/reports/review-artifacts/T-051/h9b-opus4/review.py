"""From worktree root: flock -w 7000 /tmp/yaarian-tests-b.lock python3 -u data/h9b-review3/review.py real|probe|faults"""
import os, re, secrets, socket, subprocess as sp, sys, time, threading, fcntl
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

here = Path(__file__).resolve().parent
ya = here.parents[1] / 'projects/yaarian'
base = ya/'infra/server'
look = base/'look.sh'
project = 'yaarian-set-rev9-a3'
image = 'yaarian-backend:t051-h9a'
settings = here/'temporary.env'
cfg = here/'look file'
calls = []
all_calls = ['erasing','urgent','well']

class Receiver(BaseHTTPRequestHandler):
    def do_GET(self):
        calls.append((self.path[1:], sorted(self.headers.keys())))
        self.send_response(200)
        self.end_headers()

    def log_message(self, *args):
        pass

def save(path, text, mode=0o600):
    with path.open('w') as f:
        os.fchmod(f.fileno(),mode)
        f.write(text)

def configure(port, name=project, target=cfg, comments=0):
    data = '# comment\n'*comments + f'YAARIAN_LOOK_PROJECT={name}\nYAARIAN_LOOK_PORT={port}\n'
    for key in all_calls:
        data += f'YAARIAN_LOOK_{key.upper()}_URL=http://127.0.0.1:{receiver.server_port}/{key}\n'
    save(target,data)

def verify(label, result, expected, rc):
    seen = sorted(k for k,h in calls if k!='readyz')
    bad = [line for line in result.stdout.decode().splitlines() if line.endswith('not ok')]
    print(label, result.returncode, bad, seen, 'stderr bytes',len(result.stderr))
    assert not result.stderr and all(h==['Accept','Host'] for k,h in calls)
    assert seen == expected and result.returncode == rc

def real():
    env = dict(PATH=os.environ['PATH'],HOME=os.environ['HOME'],YAARIAN_SERVER_ENV=str(settings))
    def docker(*args):
        p = sp.run(['docker',*args],capture_output=True,timeout=110,env=env,text=True)
        if p.returncode:
            raise RuntimeError((args[0],p.returncode))
        return p.stdout.strip()
    def compose(*args):
        return docker('compose','-p',project,'--env-file',str(settings),'-f',str(base/'docker-compose.yml'),
                      '-f',str(base/'docker-compose.try.yml'),*args)
    def empty():
        label = 'label=com.docker.compose.project='+project
        assert not docker('ps','-a','-q','--filter',label)
        assert not docker('network','ls','-q','--filter',label)
        print('empty project')
    def check(label, expected):
        calls.clear()
        res = sp.run(['bash',look,cfg],env={'PATH':env['PATH']},cwd='/',capture_output=True,timeout=48)
        verify(label, res, expected, int(expected!=all_calls))
    empty()
    for port in range(58921,58925):
        with socket.socket() as s:
            s.bind(('127.0.0.1',port))
    values = dict(YAARIAN_BACKEND_IMAGE=image, YAARIAN_PG_PORT='58921',YAARIAN_REDIS_PORT='58922',
                  PORT='58923',LIVEKIT_WEBHOOK_PORT='58924',LIVEKIT_API_KEY='tryout')
    for key in ['YAARIAN_DB_ADMIN_PASSWORD','YAARIAN_DB_PASSWORD','DISCOVERY_CURSOR_SECRET','LIVEKIT_API_SECRET']:
        values[key] = secrets.token_hex(24)
    data = (base/'server.env.example').read_text()
    for key,v in values.items():
        data,n = re.subn('^'+key+'=.*$',key+'='+v,data,flags=re.M)
        assert n==1
    configure(58923)
    save(settings,data)
    try:
        assert image in compose('config','--images').splitlines()
        compose('up','-d','--wait','--wait-timeout','65','--pull','never')
        assert 'tmpfs' == docker('inspect','-f','{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Type}}{{end}}{{end}}',project+'-postgres-1')
        check('healthy',all_calls)
        compose('stop','redis')
        check('Redis stopped',['erasing','urgent'])
        compose('up','-d','--wait','--wait-timeout','65','--pull','never')
        check('recovered',all_calls)
    finally:
        try:
            compose('down')
            empty()
        finally:
            save(settings,'')
    # Different users on a private tmpfs with no networking or access to the host Docker socket.
    code = """
set -eu
for u in 1000 0 0; do
    f=/tmp/settings-$u
    printf 'YAARIAN_LOOK_PROJECT=x\n' > "$f"
    chmod 600 "$f"
    chown "$u" "$f"
    out=$(setpriv --reuid "$u" --regid "$u" --clear-groups bash /look.sh "$f" || true)
    case "$out" in
      *"ready not ok"*) echo "uid $u got the locks" ;;
      *) exit 1 ;;
    esac
done
"""
    print(docker('run','--rm','--pull','never','--name',project+'-lock','--network','none','--user','0',
                 '--tmpfs','/run/lock:mode=1777','-v',str(look)+':/look.sh:ro','--entrypoint','bash',image,'-c',code))

tools = here/'tools'
pidfile = tools/'reached'
def tool(name, body):
    save(tools/name,'#!/bin/bash\n'+body+'\n',0o755)

def prepare(timer, slow=False, stubborn=False):
    tools.mkdir(exist_ok=True)
    pidfile.write_text('')
    tool('timeout','exec /usr/bin/'+timer+' "$@"')
    tool('date',"""trap '' TERM
echo $$ > "${0%/*}/reached"
exec sleep 49""" if stubborn else 'exec /usr/bin/date "$@"')
    tool('docker',r"""
[[ $LC_ALL == C && $DOCKER_CHECK == "with space" ]] || exit 1
case "$1" in
  inspect) pause 1.8; echo "running healthy 0 2026-01-01T00:00:00Z";;
  logs) pause 4.8;;
  info) pause 1.8; echo "/docker root";;
  exec)
    if [[ $* == *waiting.js* ]]; then
      if [[ -s "${0%/*}/gate" ]]; then
        echo $$ > "${0%/*}/reached"
        sleep .65
      fi
      pause 14.8
      echo "urgent_unopened=0 oldest_hours=none about_reader=0 result=ok"
    else
      pause 12.8
      echo "result=ok"
    fi;;
  *) exit 1;;
esac
""".replace('pause ','sleep ' if slow else ': '))
    pause = 'sleep 1.8\n' if slow else ''
    tool('df',pause+r"""[[ ${!#} == "/docker root" ]] && printf 'Use%%\n 70%%\n'""")
    tool('free',pause+'echo "Mem: 1000 1 1 1 1 500"')
    tool('curl',('sleep 4.8\n' if slow else '')+'exec /usr/bin/curl "$@"')
    return dict(PATH=str(tools)+':/usr/bin:/bin',DOCKER_CHECK='with space')

def started(p):
    for _ in range(1200):
        if pidfile.read_text().strip():
            return int(pidfile.read_text())
        assert p.poll() is None
        time.sleep(.005)
    raise AssertionError('missing helper')

def live(pid):
    try:
        return (Path('/proc')/str(pid)/'stat').read_text().split(') ')[1][0] != 'Z'
    except FileNotFoundError:
        return False

def check_free():
    for file in [cfg,Path('/run/lock')/(project+'-look.lock')]:
        with file.open('r') as f:
            fcntl.flock(f, fcntl.LOCK_EX|fcntl.LOCK_NB)

def probe():
    configure(receiver.server_port)
    for timer in ['timeout','gnutimeout']:
        e = prepare(timer)
        args = ['bash',look,cfg]
        calls.clear()
        verify(timer+' clean',sp.run(args,cwd='/',env=e,capture_output=True),all_calls,0)
        # DEBUG is a scheduling hook in the parent only. It sends one actual
        # TERM to this process just before the specified command runs.
        hook = tools/'schedule'
        for line in [169,172,173,174,175,176,177]:  # round 4: this head's lines
            save(hook, "trap 'if [[ $LINENO == "+str(line)+" ]]; then trap - DEBUG; echo hit; kill -TERM $$; fi' DEBUG\n")
            calls.clear()
            r = sp.run(args,cwd='/',env={**e,'BASH_ENV':str(hook)},capture_output=True,timeout=46)
            print(timer,'signal at',line,'hit' in r.stdout.decode().splitlines(),r.returncode,sorted(k for k,h in calls))
            check_free()
        for count in [1,2]:  # round 4: the last limit is in probe.py limits
            e = prepare(timer,stubborn=True)
            calls.clear()
            t = time.monotonic()
            p = sp.Popen(args,cwd='/',env=e,stdout=sp.PIPE,stderr=sp.PIPE,start_new_session=True)
            pid = started(p)
            group = os.getpgid(pid)
            assert os.getsid(pid)==p.pid and group!=p.pid
            # Independent process in another group, no signal should reach it.
            other = sp.Popen(['sleep','50'])
            try:
                for i in range(count):
                    if p.poll() is None:
                        p.terminate()
                    time.sleep(.0001)
                rc = p.wait(timeout=45)
                elapsed = time.monotonic()-t
                for _ in range(50):
                    if not live(pid): break
                    time.sleep(.01)
                print(timer,'TERMs',count,'exit',rc,'elapsed',round(elapsed,3),
                      'helper live',live(pid),'independent alive',other.poll() is None)
                check_free()
                assert not live(pid) and other.poll() is None and elapsed<45 and rc!=0
                p.communicate(timeout=2)
            finally:
                other.terminate()
                other.wait()
    e = prepare('timeout')
    gate = tools/'gate'
    save(gate,'yes')
    other = here/'another file'
    configure(receiver.server_port,comments=900)
    configure(receiver.server_port,target=other)
    calls.clear()
    p = sp.Popen(args,cwd='/',env=e,stdout=sp.PIPE)
    started(p)
    for f in (cfg,other):
        t = time.monotonic()
        r = sp.run(['bash',look,f],env=e,capture_output=True)
        print(f.name,'second',r.returncode,'lock refused',r.stdout==b'lock not ok\n',round(time.monotonic()-t,3))
        assert r.returncode==1 and r.stdout==b'lock not ok\n'
    assert p.wait(timeout=5)==0 and sorted(k for k,h in calls if k!='readyz')==all_calls
    save(other,'')
    save(gate,'')
    configure(receiver.server_port)
    e = prepare('timeout',slow=True)
    calls.clear()
    t = time.monotonic()
    r = sp.run(args,cwd='/',env=e,capture_output=True,timeout=46)
    verify('all slow '+str(round(time.monotonic()-t,3)),r,all_calls,0)
    check_free()

def faults():
    source = look.read_text()
    original = (ya/'scripts/look.test.ts').read_text()
    test = here/'scripts/look.test.ts'
    copy = here/'infra/server/look.sh'
    test.parent.mkdir(exist_ok=True)
    copy.parent.mkdir(parents=True,exist_ok=True)
    save(here/'package.json','{"type":"module"}\n')
    cases = [
        ('wrong inspect', '"$project-$service-1"', '"wrong-$service-1"','all well'),
        ('no erase line','[ "${lines##*', '[ "$lines" = "erasing=off" ] || [ "${lines##*','each thing'),
        ('slow overlap','no_lock() { echo','no_lock() { sleep 3; echo','a second look'),
        ('own 1: omit URL option',' --disallow-username-in-url','','all well'),
        ('own 2: failed date counts','now=$(date +%s) || now=""','now=$(date +%s)','each thing'),
        ('no logs deadline','timeout --foreground -k 1 5 docker logs','docker logs','what hangs'),
        ('no erase deadline','timeout --foreground -k 1 13 docker exec','docker exec','what hangs'),
        ('own 3: omit project flock',' && flock -n 9','', '.*'),
    ]
    for label,old,new,pattern in cases:
        assert source.count(old)==1
        try:
            # For the two historical hang mutants isolate the first row alone.
            suite = original
            if pattern=='what hangs':
                start = suite.index(', [{ ready: "hang" }')
                end = suite.index('  ], async ([world, called, bad])',start)
                suite = suite[:start]+',\n'+suite[end:]
            save(test,suite)
            save(copy,source.replace(old,new))
            t = time.monotonic()
            r = sp.run(['node','--test','--test-reporter=spec','--test-name-pattern='+pattern,str(test)],
                       capture_output=True, text=True, cwd=ya,timeout=325,env={**os.environ,'TMPDIR':str(here)})
            print(label,'exit',r.returncode,round(time.monotonic()-t,2))
            for line in (r.stdout+r.stderr).splitlines():
                if line.startswith(('✖','ℹ tests','ℹ pass','ℹ fail','  AssertionError','Error')):
                    print(line[:180])
        finally:
            save(copy,source)
            save(test,original)
            assert copy.read_text()==source and test.read_text()==original

def extra():
    import signal
    failures = []
    configure(receiver.server_port)
    args = ['bash',look,cfg]
    for timer in ['timeout','gnutimeout']:
        e = prepare(timer)
        baseline = cfg.read_text()
        for slash in ['//','///']:
            calls.clear()
            save(cfg,baseline.replace('http://127.0.0.1:'+str(receiver.server_port)+'/well',
                                     'http:'+slash+'u:p@127.0.0.1:'+str(receiver.server_port)+'/well'))
            verify('URL '+slash,sp.run(args,env=e,capture_output=True),['erasing','urgent'],1)
        save(cfg,baseline)
        # Catch TERM just after the shell installs its handler. No shell hooks or changes.
        hits = 0
        for i in range(30):
            calls.clear()
            p = sp.Popen(args,env=e,cwd='/',stdout=sp.PIPE,stderr=sp.PIPE)
            status = Path('/proc')/str(p.pid)/'status'
            while p.poll() is None:
                try:
                    mask = status.read_text().split('SigCgt:')[1].split()[0]
                except (FileNotFoundError, ProcessLookupError):
                    break
                if int(mask,16) & (1 << (signal.SIGTERM-1)):
                    p.terminate()
                    hits += 1
                    break
            p.communicate(timeout=5)
            if calls:
                print(timer,'early TERM',i+1,'attempts',hits,'signals, exit',p.returncode,
                      'received',sorted(k for k,h in calls))
                if hits == i+1:
                    failures.append((timer,'calls after startup TERM'))
                break
        else:
            print(timer,'no calls in early TERM trials',hits)
        check_free()
        # Bash propagates errexit through SHELLOPTS if exported by the caller.
        for opts in ['', 'errexit']:
            e = prepare(timer,stubborn=True)
            tool('date',(tools/'date').read_text().split('\n',1)[1].replace('sleep 49','sleep 4'))
            p = sp.Popen(args,env={**e,'SHELLOPTS':opts},cwd='/',start_new_session=True,
                         stdout=sp.PIPE,stderr=sp.PIPE)
            pid = started(p)
            assert os.getsid(pid)==p.pid
            p.terminate()
            rc = p.wait(timeout=5)
            time.sleep(.1)
            alive = live(pid)
            prepare(timer)
            r = sp.run(args,env=e,capture_output=True)
            print(timer,'options',opts or 'default','exit',rc,'helper live',alive,
                  'retry',r.returncode,'lock refused',r.stdout==b'lock not ok\n')
            if alive or r.returncode:
                failures.append((timer,'surviving helper',opts))
            p.communicate(timeout=6)
            for _ in range(120):
                if not live(pid): break
                time.sleep(.05)
            check_free()
        # A second, distinct settings file for the same set, with the prior slow parse.
        e = prepare(timer)
        other = here/'another file'
        configure(receiver.server_port,target=other,comments=600000)
        save(tools/'gate','yes')
        calls.clear()
        p = sp.Popen(args,env=e,stdout=sp.PIPE)
        started(p)
        save(tools/'gate','')
        t = time.monotonic()
        r = sp.run(['bash',look,other],env=e,capture_output=True)
        print(timer,'second file slow parse',round(time.monotonic()-t,3),'exit',r.returncode,
              'first',p.wait(timeout=3),'received',sorted(k for k,h in calls))
        if r.returncode != 1 or sorted(k for k,h in calls if k!='readyz') != all_calls:
            failures.append((timer,'duplicate project calls'))
        save(other,'')
        check_free()
    assert not failures, failures

def checks():
    with ThreadPoolExecutor(max_workers=2) as pool:
        mutants = pool.submit(faults)
        for run in [real,probe]:
            try:
                run()
            except Exception:
                import traceback
                traceback.print_exc()
        mutants.result()
    lint = sp.run(['npx','--no-install','eslint','.','--ignore-pattern','apps/mobile/data/**'],cwd=ya)
    print('lint exit',lint.returncode)

if __name__=='__main__':
    if sys.argv[1]=='faults':
        faults()
    else:
        receiver = ThreadingHTTPServer(('127.0.0.1',0),Receiver)
        threading.Thread(target=receiver.serve_forever,daemon=True).start()
        try:
            [{'probe':probe,'extra':extra}[one]() for one in sys.argv[1:]]
        finally:
            save(cfg,'')
            receiver.shutdown()
            receiver.server_close()

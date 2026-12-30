"""Run from repo root with the lock and timeout described in notes.md. Local traffic only."""
import os, sys, threading, subprocess, time, signal, shutil, re
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

root=Path(__file__).resolve().parent
source=Path('projects/yaarian/infra/server/look.sh').resolve()
calls=[]
mode=''
class Receiver(BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def do_GET(self):
        body=self.rfile.read(int(self.headers.get('Content-Length',0)))
        calls.append((self.server.server_port,self.command,self.path,dict(self.headers),body))
        if mode=='redirect' and self.path=='/well':
            self.send_response(302)
            self.send_header('Location','http://127.0.0.1:57871/redirected')
        else:
            self.send_response(200)
            if mode=='short'+self.path:
                self.send_header('Content-Length','100')
        self.end_headers()
        if mode=='stall'+self.path: time.sleep(6)
def start():
    for port in [57870,57871]:
        srv=ThreadingHTTPServer(('127.0.0.1',port),Receiver)
        threading.Thread(target=srv.serve_forever,daemon=True).start()
def env():
    return dict(PATH='/usr/bin:/bin',HOME=str(root),YAARIAN_LOOK_PROJECT='yaarian-set-rev7-a',
                YAARIAN_LOOK_PORT='57870',**{'YAARIAN_LOOK_'+n.upper()+'_URL':'http://127.0.0.1:57870/'+n for n in ['well','urgent','erasing']})

fake=r'''#!/bin/bash
source "${0%/*}/fixture"
key=$1
cmd=$0
cmd=${cmd##*/}
if [[ $cmd == docker ]]; then
  if [[ $key == exec ]]; then
    case "$*" in *waiting.js*) key=urgent;; *) key=erase;; esac
  fi
else key=$cmd
fi
if [[ $CASE == empty-$key ]]; then exit 0; fi
if [[ $CASE == hang-$key || $CASE == hang-all || $CASE == hang-managed && ( $cmd == docker || $cmd == df || $cmd == free ) ]]; then exec /bin/sleep 65; fi
if [[ $CASE == daemon && $cmd == docker ]]; then exit 1; fi
if [[ $CASE == signal && $key == urgent ]]; then /bin/sleep 1; fi
case $key in
  inspect)
    case $CASE in
      renamed) [[ ${!#} == *-redis-1 ]] && exit 1;;
      nohealth) echo 'running <nil> 0 2022-01-01T00:00:00Z'; exit 0;;
      truncated) echo 'running healthy 1'; exit 0;;
      back|empty-date|bad-date) echo "running healthy 1 $(/bin/date -u +%FT%TZ)"; exit 0;;
    esac
    echo 'running healthy 0 2022-01-01T00:00:00Z';;
  info) echo '/docker root';;
  df) [[ ${!#} == '/docker root' ]] || exit 1
      echo header
      if [[ $1 == --output=pcent ]]; then
          case $CASE in full|spaced-device) echo ' 85%';; *) echo ' 20%';; esac
          exit 0
      fi
      case $CASE in
        full) echo '/dev/sda 100 85 15 85% /docker root';;
        spaced-device) echo '/dev/disk name 100 85 15 85% /docker root';;
        *) echo '/dev/sda 100 20 80 20% /docker root';;
      esac;;
  free) echo "Mem: 1000 1 1 1 1 $MEM";;
  logs)
    if [[ $CASE == long* || $CASE == empty-awk ]]; then
      echo '{"error":"room_cleanup_stuck"}'
      /usr/bin/awk 'BEGIN {for(i=0;i<80000;i++) print "{\"route\":\"/internal/livekit\"}"}'
    fi;;
  date)
    [[ $CASE == bad-date && $1 == -d ]] && exit 1
    [[ $CASE == back && $1 == +%s ]] && { echo 111; exit 0; }
    exec /bin/date "$@";;
  urgent)
    case $CASE in
      about) echo 'urgent_unopened=0 oldest_hours=none about_reader=1 result=ok';;
      null) printf 'urgent_unopened=0 oldest_hours=none about_reader=0 result=o\0k\n';;
      extra) echo 'urgent_unopened=0 oldest_hours=none about_reader=0 result=ok'; echo;;
      *) echo 'urgent_unopened=0 oldest_hours=none about_reader=0 result=ok';;
    esac;;
  erase) echo "erasing=$ERASING"
    case $CASE in
      late) echo result=late;;
      exit1) echo result=ok; exit 1;;
      tail) echo result=ok; echo noise;;
      *) echo result=ok;;
    esac;;
  curl)
    if [[ $CASE == broken-curl ]]; then echo 2xx; exit 0; fi
    exec /usr/bin/curl "$@";;
  *) exec "/usr/bin/$cmd" "$@";;
esac
'''.replace('\u200c','')
file=root/'look settings'
def save(e):
    with file.open('w') as f:
        os.fchmod(f.fileno(),0o600)
        for k in list(e):
            if k.startswith('YAARIAN_LOOK_'): print(k+'='+e.pop(k),file=f)
    return e
def setup(case,**kw):
    bin=root/('bin-'+case if case.startswith('missing-') else 'bin')
    bin.mkdir(exist_ok=True)
    for cmd in ['date','docker','curl','timeout','free','df','flock','awk']:
        if case=='missing-'+cmd: continue
        if not (bin/cmd).exists():
            (bin/cmd).write_text(fake)
            (bin/cmd).chmod(0o755)
    e=env()
    e.update(PATH=str(bin),CASE=case,MEM='512',ERASING='off')
    e.update(kw)
    import shlex
    (bin/'fixture').write_text(''.join(k+'='+shlex.quote(e.pop(k))+'\n' for k in ['CASE','MEM','ERASING']))
    for cmd in ['bash','env','stat','cmp']:
        if not (bin/cmd).exists(): (bin/cmd).symlink_to('/usr/bin/'+cmd)
    return save(e)
def run(case,**kw):
    global mode
    mode=case
    calls.clear()
    p=subprocess.run(['/bin/bash',source,file],env=setup(case,**kw),capture_output=True,timeout=48)
    assert not p.stderr and all(re.fullmatch(rb'(?:call_)?(?:well|urgent|erasing|ready|postgres|redis|backend|restarts|disk|memory|log|lock|settings) (?:not )?ok',line) for line in p.stdout.splitlines())
    print(case,kw.get('ERASING',''),p.returncode,sorted(x[2] for x in calls),[s[:-7] for s in p.stdout.decode().splitlines() if s.endswith(' not ok')])
    return p
if __name__=='__main__':
    start()
    (root/'.curlrc').write_text('header = "X-Marked: test"\n')
    run('base')
    run('proxy',http_proxy='http://127.0.0.1:57871')
    run('userinfo',YAARIAN_LOOK_WELL_URL='http://test:test@127.0.0.1:57870/well')
    run('collision',well_url='old',urgent_url='old',erasing_url='old')
    for cmd in ['date','docker','curl','timeout','free','df','flock','awk']:
        run('missing-'+cmd)
        run('empty-'+cmd)
    for case in ['empty-logs','empty-inspect','empty-info','empty-urgent','empty-erase','daemon','renamed','nohealth','truncated','back','bad-date','full','spaced-device','long','about','null','extra','redirect','short/readyz','short/well','stall/readyz','broken-curl']:
        run(case)
    for v in ['off','chats','all']:
        for c in ['base','late','exit1','tail']: run(c,ERASING=v)
    run('equality',MEM='256')
    run('overflow',YAARIAN_LOOK_MIN_MEMORY_MB='18446744073709551616',MEM='1')
    run('nonsense',YAARIAN_LOOK_MIN_MEMORY_MB='junk',YAARIAN_LOOK_PORT='junk',YAARIAN_LOOK_URGENT_URL='bad\naddress')

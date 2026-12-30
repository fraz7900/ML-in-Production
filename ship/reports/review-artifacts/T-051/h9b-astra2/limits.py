"""From repo root under the b lock. All stand-ins and both receivers are local."""
import probe, os, time, subprocess
from pathlib import Path
from probe import root, file, calls, source
probe.start()
def write(path,text):
    path.write_text(text)
    path.chmod(0o755)
script=root/'look with blanks.sh'
write(script,source.read_text())
bin=root/'extra'
bin.mkdir(exist_ok=True)
def tool(name,body):
    write(bin/name,'#!/bin/bash\n'+body.replace('ROOT',str(root))+'\n')
def reset():
    global e
    e={'PATH':str(bin)+':'+probe.setup('base')['PATH']}
    for name in ['date','curl','stat','df','free','docker','timeout']:
        tool(name,'exec "ROOT/bin/'+name+'" "$@"' if name!='stat' else 'exec /usr/bin/stat "$@"')
def run(name,path=file,args=(),program=script,env=None):
    calls.clear()
    start=time.monotonic()
    p=subprocess.run(['/bin/bash',program,*args,path],env=env if env is not None else e,input=b'',capture_output=True,timeout=46)
    print(name,p.returncode,round(time.monotonic()-start,2),sorted(x[2] for x in calls),
          [s for s in p.stdout.decode().splitlines() if s.endswith('not ok')], 'stderr bytes',len(p.stderr),
          'auth?',any('Authorization' in x[3] for x in calls))
    return p.returncode
reset()
assert run('no HOME, spaces')==0

# Open the same file while the first job owns the lock. A block of valid
# comments delays both parses. The stand-in gates only the first urgent.
tool('docker',r'''
if [[ $* == *waiting.js* && ! -s "ROOT/reached" ]]; then
    echo started > "ROOT/reached"
    /bin/sleep 0.35
fi
exec "ROOT/bin/docker" "$@"''')
gate=root/'reached'
gate.write_text('')
baseline=file.read_text()
file.write_text('# comment\n'*100000+baseline)
calls.clear()
t=time.monotonic()
one=subprocess.Popen(['/bin/bash',script,file],env=e,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
while not gate.stat().st_size and one.poll() is None: time.sleep(.005)
assert one.poll() is None and gate.stat().st_size
print('first owns lock',time.monotonic()-t)
two=subprocess.Popen(['/bin/bash',script,file],env=e,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
one.communicate(timeout=45)
print('first exit',one.returncode,time.monotonic()-t)
two.communicate(timeout=45)
print('second exit',two.returncode,time.monotonic()-t,'calls',sorted(x[2] for x in calls))
reset()
for ver in ['timeout','gnutimeout']:
    tool('timeout','exec /usr/bin/'+ver+' "$@"')
    tool('date',r'''
echo $$ > "ROOT/extra/pid"
trap '' TERM
exec /bin/sleep 48''')
    calls.clear()
    marker=bin/'pid'
    marker.write_text('')
    job=subprocess.Popen(['/bin/bash',script,file],env=e,stdout=subprocess.PIPE,stderr=subprocess.PIPE,start_new_session=True)
    for _ in range(150):
        if marker.read_text(): break
        time.sleep(.02)
    pid=int(marker.read_text())
    assert os.getsid(pid)==job.pid
    time.sleep(.3)
    start=time.monotonic()

    job.wait(timeout=44)
    print(ver,'exit',job.returncode,'elapsed',round(time.monotonic()-start,1),'child alive',Path('/proc/'+str(pid)).exists())
    tool('date','exec /usr/bin/date "$@"')
    run('lock retry after '+ver)
    job.communicate(timeout=52)
    while Path('/proc/'+str(pid)).exists() and time.monotonic()-start<51: time.sleep(.1)
    run('retry on helper exit')
    print('last helper exited',round(time.monotonic()-start,1))
reset()
run('recovered')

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
baseline=file.read_text()
for name,data in [
    ('no LF',baseline.rstrip()),
    ('CRLF',baseline.replace('\n','\r\n')),
    ('duplicate',baseline+'YAARIAN_LOOK_PORT=1\n'),
    ('punctuation',baseline.replace('/well','/well?a=b#fragment')),
    ('space',baseline.replace('/well','/well now')),
    ('NUL',baseline+'UNKN\x00OWN=1\n'),
    ('large','#'+'x'*2000000+'\n'+baseline),
    ('triple slash',baseline.replace('http://127.0.0.1:57870/well','http:///test:test@127.0.0.1:57870/well'))]:
    file.write_text(data)
    run(name)
file.write_text(baseline)
link=root/'alias'
if not link.is_symlink(): link.symlink_to(file)
fifo='/proc/self/fd/0'
for name,path in [('symlink',link),('fifo',fifo),('device','/dev/null')]: run(name,path)
run('odd docker',env={**e,'DOCKER_FOO':'a * b = c\n','DOCKER_CONFIG':str(root/'foo bar')})
run('missing utilities',env={'PATH':'/absent'})
run('caller curl function',env={**e,'BASH_FUNC_curl%%':'() { exit 3; }'})
init=root/'startup'
init.write_text('echo startup-ran\n')
p=subprocess.run(['/bin/bash',script,file],env={**e,'BASH_ENV':str(init)},capture_output=True)
print('BASH_ENV stdout changed',b'startup-ran' in p.stdout)
tool('curl',r'''
if [[ $well_url == *57870* ]]; then echo leaked >> "ROOT/extra/seen"; fi
exec /usr/bin/curl "$@"''')
seen=bin/'seen'
seen.write_text('')
run('ordinary exported names',env={**e,'well_url':'old'})
print('export count',len(seen.read_text().splitlines()))
run('manual clean',args=('--clean',),env={**e,'well_url':'old'})
print('export count',len(seen.read_text().splitlines()))
reset()
swap=root/'replacement'
swap.write_text(baseline.replace('/well','/other'))
swap.chmod(0o644)
tool('stat',r'''
/usr/bin/stat "$@" || exit 1
/usr/bin/mv -f "ROOT/replacement" "ROOT/look settings"''')
run('replace during stat')
print('mode after replacement',oct(file.stat().st_mode&0o777))
reset()
tool('date','if [[ $1 == +%s ]]; then /usr/bin/date +%s; exit 1; fi\nexec /usr/bin/date "$@"')
run('date numeric with exit 1')
reset()
tool('df',"printf '         Capacity\\n         10%%\\n'")
tool('free',"printf 'Mem:  10000000000 1 1 1 1      8000000000\\n'")
for suffix in ['','.1','.123456','.123456789','+00:00']:
    stamp='2020-01-01T00:00:00'+suffix+('' if suffix.startswith('+') else 'Z')
    tool('docker','if [[ $1 == inspect ]]; then echo "running healthy 0 '+stamp+'"; exit; fi\nexec "ROOT/bin/docker" "$@"')
    run('wide fields '+suffix)
reset()
for dest in [str(root/'nonexistent'),'/sys']:
    copy=root/'lock location.sh'
    write(copy,source.read_text().replace('/run/lock/',dest+'/'))
    run('unavailable lock dir',program=copy)
reset()
tool('curl',r'''
IFS= read -r data
if [[ $data == */urgent* ]]; then exec /bin/sleep 44; fi
printf '%s\n' "$data" | /usr/bin/curl "$@"''')
run('urgent curl hangs, erase healthy')
reset()

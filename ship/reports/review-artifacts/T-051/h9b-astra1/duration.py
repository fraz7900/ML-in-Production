"""Timing, signals, lock identity and process checks. All process groups created here."""
from probe import *
import probe
start()
script=root/'readonly.sh'
script.write_text(source.read_text())
script.chmod(0o444)
def spawn(case,path=source,**kw):
    return subprocess.Popen(['/bin/bash',path],env=setup(case,**kw),start_new_session=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
def finish(p,limit):
    try:
        out,err=p.communicate(timeout=limit)
        print('exit',p.returncode,'calls',sorted(x[2] for x in calls),'stderr bytes',len(err))
        return p.returncode
    except subprocess.TimeoutExpired:
        print('still running at',limit,'s; calls',sorted(x[2] for x in calls))
        os.killpg(p.pid,signal.SIGKILL)
        p.communicate(timeout=5)
        return 124
def process_info(p):
    found=[]
    for proc in Path('/proc').glob('[0-9]*'):
        try:
            if os.getsid(int(proc.name))!=p.pid or int(proc.name)==p.pid: continue
            argv=(proc/'cmdline').read_bytes()
            environ=(proc/'environ').read_bytes()
            found.append(((proc/'comm').read_text().strip(),b'127.0.0.1:57700/' in argv,b'127.0.0.1:57700/' in environ))
        except (OSError,ValueError): pass
    print('children (name,URL in argv,URL in env)',found)
for case in ['normal','collision']:
    calls.clear()
    probe.mode='stall/readyz'
    p=spawn(case,**({'well_url':'old','urgent_url':'old','erasing_url':'old'} if case=='collision' else {}))
    time.sleep(.35)
    process_info(p)
    finish(p,7)
probe.mode=''
for sig in [signal.SIGTERM,signal.SIGKILL]:
    calls.clear()
    p=spawn('signal')
    time.sleep(.3)
    print('signal',sig,'before',sorted(x[2] for x in calls))
    p.send_signal(sig)
    p.wait()
    process_info(p)
    finish(spawn('normal'),2)
    finish(p,4)
    time.sleep(.1)
    process_info(p)
calls.clear()
p=spawn('signal',script)
time.sleep(.2)
print('same read-only script')
finish(spawn('normal',script),2)
other=root/'next.sh'
other.write_text(source.read_text())
other.chmod(0o444)
other.replace(script)
print('after atomic replacement')
finish(spawn('normal',script),2)
finish(p,3)
for case in ['hang-all','hang-date','hang-awk','hang-curl','hang-timeout','hang-managed','hang-flock']:
    calls.clear()
    t=time.monotonic()
    p=spawn(case)
    print(case)
    finish(p,46 if case in ['hang-all','hang-managed'] else 2)
    print('elapsed',round(time.monotonic()-t,2))
    process_info(p)
script.chmod(0o644)


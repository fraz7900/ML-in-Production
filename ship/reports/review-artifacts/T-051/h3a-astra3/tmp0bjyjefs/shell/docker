#!/usr/bin/env python3
"""PATH observer. Save only events, never command payloads, settings or inspect output."""
import os,subprocess,sys,signal,json,time
from pathlib import Path
tree=Path(__file__).resolve().parent
args=sys.argv[1:]
case=tree.name
def note(msg):
    with (tree/'trace').open('a') as f:
        print(msg,file=f)
def invoke(*args):
    return subprocess.check_output(['/usr/bin/docker',*args],text=True).strip()
def stop():
    note("SIGINT")
    os.kill(os.getppid(),signal.SIGINT)
if '-p' in args and args[0]=='compose':
    project=args[args.index('-p')+1]
    assert project.startswith('yaarian-set-try-')
    (tree/'project').write_text(project)
    if 'up' in args:
        assert args[args.index('--pull')+1]=='never'
    if args[-2:]==['stop','redis']:
        note('stop Redis')
        if case=='during-check': stop()
    if '--timeout' in args and 'down' in args:
        note('final down')
        if case=='during-clean': stop()
        if case=='stalled-pipe':
            if not (tree/'lost').exists():
                (tree/'lost').touch()
                stop()
            sys.exit(1)
    if 'exec' in args and 'backend' in args and '/readyz' in args[-1]:
        test=json.loads(invoke('inspect','-f','{{json .Config.Healthcheck.Test}}',project+'-backend-1'))
        note('mode='+test[0]+' argv matches='+str(args[args.index('backend')+1:]==test[1:]))
        note('redis='+invoke('inspect','-f','{{.State.Status}}',project+'-redis-1'))
        result=subprocess.run(['/usr/bin/docker',*args],capture_output=True)
        note('exec exit='+str(result.returncode)+' unable to execute='+str(b'executable file not found' in result.stdout+result.stderr or b'no such file' in result.stdout+result.stderr))
        sys.exit(result.returncode)
    if args[-2:]==['start','redis']:
        note('restart Redis')
        rc=subprocess.call(['/usr/bin/docker',*args])
        for attempt in range(12):
            states=[invoke('inspect','-f','{{.State.Health.Status}}',project+'-'+service+'-1') for service in ('postgres','redis','backend')]
            note(' '.join(states))
            if states==['healthy']*3: break
            time.sleep(1)
        sys.exit(rc)
    if args[-2:]==['logs','--no-color']:
        result=subprocess.run(['/usr/bin/docker',*args],capture_output=True)
        settings=Path(args[args.index('--env-file')+1])
        secrets=[l.split('=',1)[1].encode() for l in settings.read_text().splitlines() if l.startswith(('YAARIAN_DB_PASSWORD=','YAARIAN_DB_ADMIN_PASSWORD=','LIVEKIT_API_SECRET=','DISCOVERY_CURSOR_SECRET='))]
        assert len(secrets)==4 and all(len(v)==48 for v in secrets)
        note('distinct secrets present='+str(sum(v in result.stdout+result.stderr for v in secrets)))
        sys.stdout.buffer.write(result.stdout)
        sys.stderr.buffer.write(result.stderr)
        sys.exit(result.returncode)
if case=='stalled-pipe' and (tree/'lost').exists():
    sys.exit(1)
os.execv('/usr/bin/docker',['docker',*args])

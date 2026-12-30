"""Run from worktree root. Every try-out gets a separate lock. Only scratch copies change."""
from pathlib import Path
import subprocess,shutil
s=Path(__file__).resolve().parent
src=Path('projects/yaarian').resolve()
def run(name,*cmd):
    result=subprocess.run(['flock','-w','7000','/tmp/yaarian-tests-a.lock',*cmd],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    (s/(name+'.txt')).write_text(result.stdout+'\nexit '+str(result.returncode)+'\n')
    print(name,result.returncode,[x for x in result.stdout.splitlines() if 'FAIL' in x or 'left 30' in x or 'stopped by' in x],flush=True)
    if 'FAIL cleanup' in result.stdout or 'Traceback' in result.stdout: raise RuntimeError(name)
run('850','python3',s/'F-T-051-850.py')
for case in ['missing','interrupt']:
    run(case,'python3',s/'F-T-051-847-848.py',case)
for case in ['no-script','no-docker','c-project','c-refusal','hup-err@1','c-redis','c-main-up']:
    run(case,'python3',s/'signals.py',case)
faults=['healthz','pg-norestart','trust','logs-10g','bypassrls','owner-admin','aof-on','role-logs-all','no-depends']
add={
    'sampling':('log_connections=off','log_transaction_sample_rate=1'),
    'limits':('max-size: "10m", max-file: "5"','max-size: "20m", max-file: "7"'),
    'socket':('"-h", "127.0.0.1", ',''),
    'shortstop':('stop_grace_period: 60s','stop_grace_period: 30s'),
    'failready':('r.ok ? 0 : 1','r.ok ? 0 : 0'),
}
for name in faults+list(add):
    tree=s/'trees'/name/'projects/yaarian'
    if name in add:
        shutil.copytree(s/'trees/clean/projects/yaarian',tree,dirs_exist_ok=True)
        f=tree/'infra/server/docker-compose.yml'
        a,b=add[name]
        assert f.read_text().count(a)==1
        f.write_text(f.read_text().replace(a,b))
    try:
        run(name,src/'node_modules/.bin/tsx',tree/'scripts/try-server-set.ts','yaarian-backend:t051-h3a')
    finally:
        shutil.copytree(src/'infra/server',tree/'infra/server',dirs_exist_ok=True)

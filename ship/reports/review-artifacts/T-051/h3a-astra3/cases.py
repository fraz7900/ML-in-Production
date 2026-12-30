"""Run from worktree root via python3 data/h3a-astra3/cases.py. One lock per test."""
import subprocess,os,sys,shutil,time,fcntl,re,tempfile
from pathlib import Path
from baseline import s,lock
src=Path('projects/yaarian').resolve()
sql='infra/server/init-role.sql'
compose='infra/server/docker-compose.yml'
database='CREATE DATABASE yaarian OWNER yaarian_server;'
probe="""        - CMD
        - node
        - -e
        - >-
          fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/readyz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"""
faults={
    'member':(sql,database,database+'\nGRANT pg_read_all_data TO yaarian_server;'),
    'admin-log':(sql,database,database+'\n\\getenv admin POSTGRES_PASSWORD\n\\echo :admin'),
    'accept503':(compose,'r.ok ? 0 : 1','r.ok || r.status === 503 ? 0 : 1'),
    'socket':(compose,'"-h", "127.0.0.1", ',''),
    'shell':(compose,probe,"""        - CMD-SHELL
        - >-
          node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/readyz').then(() => process.exit(0), () => process.exit(1))" """.rstrip())
}
def left(project):
    label='label=com.docker.compose.project='+project
    return [subprocess.check_output(['docker',*cmd,'--filter',label],text=True).strip() for cmd in (['ps','-aq'],['network','ls','-q'],['volume','ls','-q'])]
def test(case):
    tree=Path(tempfile.mkdtemp(dir=s))/case
    app=tree/'projects/yaarian'
    shutil.copytree(src/'infra/server',app/'infra/server')
    (app/'scripts').mkdir()
    shutil.copy(src/'scripts/try-server-set.ts',app/'scripts/try-server-set.mts')
    shutil.copy(s/'observe.py',tree/'docker')
    (tree/'docker').chmod(0o700)
    if case in faults:
        file,a,b=faults[case]
        old=(app/file).read_text()
        assert old.count(a)==1
        (app/file).write_text(old.replace(a,b))
    stalled=case=='stalled-pipe'
    rd,wr=os.pipe()
    if stalled:
        size=fcntl.fcntl(wr,fcntl.F_GETPIPE_SZ)
        assert os.write(wr,b'x'*size)==size
    try:
        with open('/dev/full','wb') as sink:
            child=subprocess.Popen(['node','scripts/try-server-set.mts','yaarian-backend:t051-h3a'],cwd=app,
                env=dict(os.environ,PATH=str(tree)+':'+os.environ['PATH']),stdout=sink if stalled else subprocess.PIPE,stderr=wr)
            os.close(wr)
            if stalled:
                while child.poll() is None and not (tree/'lost').exists(): time.sleep(.1)
                time.sleep(8)
                early=child.poll()
                assert len(os.read(rd,size))==size
            out=(child.communicate()[0] or b'').decode()
            err=os.read(rd,8192).decode()
            os.close(rd)
    finally:
        if case in faults:
            (app/file).write_text(old)
            assert (app/file).read_bytes()==(src/file).read_bytes()
    project=(tree/'project').read_text()
    assert re.fullmatch('yaarian-set-try-[0-9a-f]{8}',project)
    files=list(tree.glob('data/server-set-try-*/server.env'))
    remains=left(project)
    report=f'{case} {project} exit {child.returncode} settings={len(files)} left={remains}\n'
    if stalled: report+=f'exit before pipe drained={early}\n'
    if any(remains):
        subprocess.run(['docker','compose','-p',project,'down','--remove-orphans'],cwd=app,check=True)
        report+='after recovery='+str(left(project))+'\n'
    assert not any(left(project))
    for f in files: f.write_text('')
    report+=(tree/'trace').read_text()+'stderr='+repr(err)+'\n'+out
    assert not re.search(r'(?<![a-f0-9])[a-f0-9]{48}(?![a-f0-9])',report)
    (s/(case+'.txt')).write_text(report)
    print('\n'.join(l for l in report.splitlines() if not l.startswith(('ok ','project ','settings file')) or 'Redis' in l),flush=True)
if len(sys.argv)==1:
    for case in ['during-check','during-clean',*faults,'stalled-pipe']:
        subprocess.run(lock+['python3',__file__,case],check=True)
else:
    test(sys.argv[1])

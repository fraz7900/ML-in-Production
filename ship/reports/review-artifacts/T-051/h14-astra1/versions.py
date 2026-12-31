from images import *
import signal
preflight(range(27730,27734))
assert not run(['docker','image','ls','-q',project])
compile_head()
# Keep the command's image list on our three tags, compose on the memory override, lock in scratch.
script=(S/'yaarian.sh').read_text().replace('project=yaarian-server','project='+project).replace('lock_dir=/run/lock','lock_dir='+str(D))
script=script.replace('-f "$dir/docker-compose.yml"',f'-f "{S}/docker-compose.yml" -f "{S}/docker-compose.try.yml"')
script=script.replace("}}' yaarian-backend)","}}' --filter 'reference=yaarian-backend:h14-rev-a-*')")
assert 'h14-rev-a-*' in script
(D/'yaarian.sh').write_text(script)
settings['YAARIAN_BACKEND_IMAGE']=project+':live'
save()
def version(action,case='',code=0,expects=''):
    cmd=['bash',str(D/'yaarian.sh'),str(f),action]+(['h14-rev-a-'+case] if case else [])
    p=sp.Popen(cmd,env=env,stdout=sp.PIPE,stderr=sp.STDOUT,text=True)
    if expects=='cut off':
        for i in range(160):
            if run(['docker','image','ls','-q',project+':live']).strip()==run(['docker','image','ls','-q',prefix+case]).strip():
                p.send_signal(signal.SIGTERM)
                break
            time.sleep(.15)
    out=p.communicate(timeout=190)[0]
    print(action,case,p.returncode,out.strip(),flush=True)
    if p.returncode!=code or expects not in out:
        logs=server('logs','--since','10m','backend')
        print(re.findall('startup_failed|port_in_use|EACCES|redis_unreachable|files_limit_setting_required|Cannot find module',logs))
    assert p.returncode==code and expects in out
try:
    for case in ['one','two','bad']: build(case)
    start()
    version('status')
    version('deploy','one',expects='ready:')
    version('deploy','two',expects='ready:')
    version('deploy','bad',1,'not deployed. Back in service:')
    version('status')
    version('back','one',expects='ready:')
    version('deploy','two',1,'cut off')
    version('status')
    version('deploy','two')
    version('status',expects='ready yes')
    server('exec','-T','postgres','psql','-U','postgres','-d','yaarian','-c',"INSERT INTO schema_migrations VALUES ('999_trial.sql')")
    version('back','one',1,'Nothing was changed')
    version('status',expects='refused:')
finally:
    cleanup()
    for tag in run(['docker','image','ls','--format','{{.Tag}}',project]).splitlines():
        assert re.fullmatch('live|started-[a-f0-9]{12}',tag)
        run(['docker','image','rm',project+':'+tag])
    assert not run(['docker','image','ls','-q',project])
    discard()

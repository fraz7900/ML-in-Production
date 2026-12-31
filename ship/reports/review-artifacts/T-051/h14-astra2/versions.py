from operator_tools import *
preflight([27820,27821,27822,27823,27831])
assert not run(['docker','image','ls','-q',project])
compile_head()
# Isolate tags and locks, use memory, read the two existing inline probes from files.
script=(S/'yaarian.sh').read_text().replace('project=yaarian-server','project='+project).replace('lock_dir=/run/lock','lock_dir='+str(D))
script=script.replace('-f "$dir/docker-compose.yml"',f'-f "{S}/docker-compose.yml" -f "{S}/docker-compose.try.yml"')
script=script.replace("}}' yaarian-backend)","}}' --filter 'reference=yaarian-backend:h14-rev2-a-*')")
assert 'h14-rev2-a-*' in script
script=script.replace('run --rm --pull never','run -i --rm --pull never').replace('-c "$list"',f'< "{D}/migrations.sh"')
script=script[:script.index('compose exec -T backend node -e')]+f'compose exec -T backend node < "{D}/ready.js"\n'+script[script.index('}\nserving()'):]
(D/'yaarian.sh').write_text(script)
settings['YAARIAN_BACKEND_IMAGE']=project+':live'
save()
def version(action,case='',code=0,expects=''):
    cmd=['bash',str(D/'yaarian.sh'),str(f),action]+(['h14-rev2-a-'+case] if case else [])
    p=sp.Popen(cmd,env=env,stdout=sp.PIPE,stderr=sp.STDOUT,text=True)
    out=p.communicate(timeout=190)[0]
    print(action,case,p.returncode,out.strip(),flush=True)
    if p.returncode!=code or expects not in out:
        logs=server('logs','--since','10m','backend')
        print(re.findall('startup_failed|port_in_use|EACCES|redis_unreachable|files_limit_setting_required|Cannot find module',logs))
    assert p.returncode==code and expects in out
    return out

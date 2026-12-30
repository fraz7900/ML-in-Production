"""Run from repository root. Only change the scratch copy, restore after every test."""
from pathlib import Path
import subprocess,os
root=Path(__file__).resolve().parent
y=Path('projects/yaarian').resolve()
source=(y/'infra/server/look.sh').read_text()
script=root/'infra/server/look.sh'
script.parent.mkdir(exist_ok=True,parents=True)
test=root/'scripts/look.test.ts'
test.parent.mkdir(exist_ok=True)
test.write_text((y/'scripts/look.test.ts').read_text())
(root/'package.json').write_text('{"type":"module"}\n')
script.write_text(source)
def execute(args):
    p=subprocess.run(args,cwd=y,text=True,capture_output=True,timeout=125,env={**os.environ,'TMPDIR':str(root)})
    print('exit',p.returncode)
    for line in (p.stdout+p.stderr).splitlines():
        if line.startswith(('✔','✖','✗','  AssertionError','# fail','not ok','Error','TypeError')): print(line[:180])
    return p.returncode
for old,new,pattern in [
    ('< disk_limit_percent','<= disk_limit_percent','each thing'),
    ('> allowed','>= allowed','all well'),
    ('about_reader=0','about_reader=1','all well'),
    ('< restart_quiet_seconds','< 30','each thing'),
    ('-A \'\'','-A test','all well'),
    ('> 10#$min_memory_mb','>= 0','each thing'),
    ('--since 10m','--since 10s','all well'),
    ('logs --since 10m "$backend"','logs --since 10m wrong','all well'),
    ('== *00','== *','a settings file'),
    ('{1,6}', '+', 'each thing'),
    ("[0-9]{4}-[0-9]{2}", "[0-9]{8}-[0-9]{2}",'all well'),
    ('cmp -s -','cmp -n 59 -s -','each thing'),
    ('code=$(status_of "http://127.0.0.1:$port/readyz") &&','code=$(status_of "http://127.0.0.1:$port/readyz");','each thing'),
    ('[[ ${authority%%/*} != *@* ]] || return 1',':','a service'),
    ('code=$(status_of "$2") &&','code=$(status_of "$2");','a service'),
    ('project=$value','project=yaarian-set-rev7-a-wrong','all well'),
    ('"$project-$service-1"','"wrong-$service-1"','all well|each thing|what still'),
    ('= "result=ok" ]','= "result=ok" ] || [ "$lines" = "erasing=off" ]','each thing'),
    ('then echo "lock not ok"','then sleep 3; echo "lock not ok"','a second look'),
]:
    assert source.count(old)==1
    print('replace',old,'with',new)
    try:
        script.write_text(source.replace(old,new))
        execute(['node','--test','--test-reporter=spec','--test-name-pattern='+pattern,str(test)])
    finally:
        script.write_text(source)
        assert script.read_text()==source
# Compare today's surviving mutations with the previous suite.
def previous(name):
    return subprocess.check_output(['git','show','926e6d63b:projects/yaarian/'+name],text=True)
old_source=previous('infra/server/look.sh')
try:
    test.write_text(previous('scripts/look.test.ts'))
    for old,new,pattern in [
        ('# One look','# One look','all well|each thing'),
        ('"$project-$service-1"','"wrong-$service-1"','all well'),
        ('= "result=ok" ]','= "result=ok" ] || [ "$lines" = "erasing=off" ]','each thing'),
        ('then echo "lock not ok"','then sleep 3; echo "lock not ok"','a second look')]:
        assert old_source.count(old)==1
        print("round one",old)
        try:
            script.write_text(old_source.replace(old,new))
            execute(['node','--test','--test-reporter=spec','--test-name-pattern='+pattern,str(test)])
        finally:
            script.write_text(source)
finally:
    test.write_text((y/'scripts/look.test.ts').read_text())

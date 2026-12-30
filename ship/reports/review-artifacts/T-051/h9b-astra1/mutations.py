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
    p=subprocess.run(args,cwd=y,text=True,capture_output=True,timeout=90,env={**os.environ,'TMPDIR':str(root)})
    print('exit',p.returncode)
    for line in (p.stdout+p.stderr).splitlines():
        if line.startswith(('✔','✖','✗','  AssertionError','# fail','not ok','Error','TypeError')): print(line[:180])
    return p.returncode
assert execute(['npx','--no-install','tsx','scripts/look.test.ts'])==0
for old,new,pattern in [
    ('< disk_limit_percent','<= disk_limit_percent','each thing'),
    ('> allowed','>= allowed','all well'),
    ('about_reader=0','about_reader=1','all well'),
    ('< restart_quiet_seconds','< 30','each thing'),
    ('-A \'\'','-A test','all well'),
    ('>= 10#$min_memory_mb','>= 0','each thing'),
    ('--since 10m','--since 10s','.*'),
]:
    assert source.count(old)==1
    print('replace',old,'with',new)
    try:
        script.write_text(source.replace(old,new))
        execute(['node','--test','--test-reporter=spec','--test-name-pattern='+pattern,str(test)])
    finally:
        script.write_text(source)
        assert script.read_text()==source


"""Review checks on saved evidence from worktree root. Docker read-only for identified projects."""
from pathlib import Path
import json,re,subprocess
s=Path(__file__).resolve().parent
assert subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()=='b468352773ab29cae69f28fbf9db61eea6ab7621'
assert not subprocess.check_output(['git','status','--porcelain'])
projects={'yaarian-set-rev2-a','yaarian-set-try-f33dfc30'}
for f in s.glob('*.txt'):
    projects.update(re.findall('yaarian-set-try-[a-f0-9]{8}',f.read_text()))
for f in s.rglob('server.env'):
    assert not f.stat().st_size,f
for f in s.glob('*.env'):
    assert not f.stat().st_size,f
for folder in (s/'trees').iterdir():
    for name in ['docker-compose.yml','docker-compose.try.yml','server.env.example','init-role.sql']:
        assert (folder/'projects/yaarian/infra/server'/name).read_bytes()==(Path('projects/yaarian/infra/server')/name).read_bytes()
for cmd in [['docker','ps','-a','--format','{{.Names}}'],['docker','network','ls','--format','{{.Name}}'],['docker','volume','ls','--format','{{.Name}}']]:
    seen=subprocess.check_output(cmd,text=True).splitlines()
    own=sorted(n for n in seen if any(n.startswith(p) for p in projects))
    print(cmd[1],own)
    assert own==(['yaarian-set-rev2-a_postgres_data'] if cmd[1]=='volume' else [])
print('Projects checked',len(projects),sorted(projects))
print('Clean status, mutations restored and no settings with secrets')

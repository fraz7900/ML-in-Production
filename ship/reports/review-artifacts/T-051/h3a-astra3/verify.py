"""Evidence checks from worktree root. After all runs: python3 data/h3a-astra3/verify.py."""
from pathlib import Path
import re
s=Path(__file__).resolve().parent
def log(name):
    return (s/(name+'.txt')).read_text()
for name in ['early','trap0','during-check','during-clean']:
    data=log(name)
    assert 'exit 1' in data and 'settings=0' in data and 'stopped by SIGINT' in data
    assert 'FAIL' not in data and 'all checks ok' not in data
for name,expected in [('daemon','the Docker daemon'),('no-docker','docker compose'),('no-script','script')]:
    data=log(name)
    assert 'settings=0' in data and 'exit 1' in data and 'missing: '+expected in data
for ms in [65,90,115,140]:
    data=log('907-'+str(ms))
    assert data.count('exit 1, settings=False, signal=True, unexpected lines=[]')==3
    assert data.count('at the end nothing, 5 s later nothing')==3
assert 'settings=0' in log('absent') and 'exit 1' in log('absent')
for name in ['pipe','away-full']:
    data=log(name)
    assert re.search(r'stderr[= ].*FAIL cleanup: something may be left: docker compose -p yaarian-set-try-[a-f0-9]{8} down --remove-orphans; then remove .*/server-set-try-\w+',data)
assert "after printed command ['', '', '']" in log('away-full')
for name,check in [('socket','the health checks'),('member',"the server's database role"),('admin-log','no value of a statement'),('accept503','/readyz follows Redis')]:
    data=log(name)
    assert f"exit 1 settings=0 left=['', '', '']" in data and 'FAIL '+check in data
    assert 'healthy healthy healthy' in data and 'mode=CMD argv matches=True' in data and 'redis=exited' in data
    assert not re.search(r'(?<![a-f0-9])[a-f0-9]{48}(?![a-f0-9])',data)
assert 'distinct secrets present=1' in log('admin-log') and 'secrets in 1' in log('admin-log')
for name in ['stock','typecheck','lint']:
    assert log(name).rstrip().endswith('exit 0')
assert 'all checks ok' in log('stock')
for path in s.rglob('server.env'):
    assert not path.stat().st_size
for path in s.glob('tmp*/*/projects/yaarian/infra/server/*'):
    assert path.read_bytes()==(Path('projects/yaarian/infra/server')/path.name).read_bytes()
print('Verified baseline, tools, 12 startup stops, two later stops, recovery, four mutations, no nonempty settings or remaining mutations.')

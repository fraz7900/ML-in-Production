from pathlib import Path
import json
p=Path(__file__).parent
data=json.loads((p/'result.json').read_text())
seen=set()
for s in data['slices']:
 assert len(s['head'])==len(s['base'])==40
 if seen: assert prev==s['base']
 prev=s['head']
 failed=False
 for f in s['findings']:
  assert set(f)==set('id severity class status file line title evidence test decision'.split())
  assert f['id'] not in seen
  seen.add(f['id'])
  assert f['evidence'].startswith(('[ordinary mistake]','[missing context]'))
  assert f['status'] in ['open','fixed']
  assert Path(f['file']).is_file()
  assert 1<=f['line']<=len(Path(f['file']).read_text().splitlines())
  if f['status']=='open':
   print(s['slice'],f['id'],f['severity'],f['title'])
   failed |= f['severity'] in ('MAJOR','BLOCKER') and f['class'] in ('new','regression')
 assert s['verdict']==('FAIL' if failed else 'PASS')
assert all('F-T-052-'+str(n) in seen for n in [*range(2080,2092),*range(2100,2113)])
print('all 25 prior IDs accounted for')

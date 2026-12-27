import tarfile,subprocess
from pathlib import Path
p=Path('data/j5-s/HEAD/projects/yaarian/services/backend')
archive=subprocess.Popen(['git','archive','e13b55f1:projects/yaarian/services/backend','src','migrations','package.json'],stdout=subprocess.PIPE)
with tarfile.open(fileobj=archive.stdout, mode='r|') as t:t.extractall(p/'old',filter='data')
assert archive.wait()==0
src=(p/'src/review-s.test.ts').read_text()
test=src[src.index('it("late redis'):src.index('it("notice inventory')]
imports='\n'.join(l for l in src.splitlines() if l.startswith('import') and any(s in l for s in ['vitest','app.js','test-db','pair-lock-harness','small-clean','ioredis']))
test='\n'.join(l for l in test.splitlines() if 'vi.spyOn(erase,' not in l).replace(',er=erase.createEraseLoop,called=vi.fn()','').replace('expect(called).not.toHaveBeenCalled();','')
(p/'old/src/late.test.ts').write_text(imports+'\n'+test)

# Run only in disposable archived c1a02a2 apps/mobile after npm ci and build:shared.
import subprocess
from pathlib import Path
p=Path('docs/client-sync.md')
original=p.read_text()
lines=original.splitlines(True)
assert 'During a write' in lines[47] and 'Before the verifying' in lines[166]
lines[47:52]=['   - A differing event during a write is ignored. No verifying GET is ever sent.\n']+['']*4
lines[166:174]=['1. Ignore every disagreement and never verify.\n']
try:
    p.write_text(''.join(lines))
    result=subprocess.run(['npm','test','--','--runInBand','--runTestsByPath','__tests__/clientSync.acceptance.test.ts','-t','R2 reviewer design traces'])
    assert result.returncode != 0, 'All adapted cases survived removal of the verifying GET'
finally:
    p.write_text(original)

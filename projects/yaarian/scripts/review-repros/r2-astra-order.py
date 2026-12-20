# Run in projects/yaarian. Include the bootstrapper in the workflow order check.
import yaml,re
from pathlib import Path
steps=yaml.safe_load(Path('../../.github/workflows/yaarian.yml').read_text())['jobs']['yaarian']['steps']
before=[]
for step in steps:
 cmd=step.get('run','')
 if cmd=='node scripts/check-pnpm-guards.mjs':break
 if cmd.startswith('node scripts/'):
  for line in Path(cmd[5:]).read_text().splitlines():
   if 'execFileSync(' in line and '"pnpm"' in line:before.append(line.strip())
else:raise AssertionError('no guard')
print('pre-guard pnpm invocations',before)
assert not before,'the installer invokes pnpm before the guard outside the project'

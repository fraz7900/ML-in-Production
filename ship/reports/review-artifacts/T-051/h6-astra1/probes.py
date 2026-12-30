"""Generate and run extra failing cases using the PR's fake Docker and unmodified script."""
from pathlib import Path
import subprocess
root=Path(__file__).resolve().parent
ya=root.parents[1]/'projects/yaarian'
table=(ya/'scripts/server-command.test.ts').read_text().split('// Each row:')[0]
table=table.replace('../../../data/h6/','./table-cases/').replace('../infra/server/yaarian.sh','../../projects/yaarian/infra/server/yaarian.sh')
table=table.replace('const path = __dirname', 'const path = __dirname')
table=table.replace('if (step === "image-ls")', '''if (step === "run" && s.commitLate) {
  s.db.push("048_new.sql"); s.commitLate = false;
}
if (step === "image-ls")''')
table=table.replace('c.health === "healthy" ? 0 : 1','!s.offline && c.health === "healthy" ? 0 : 1')
table=table.replace('import { chmodSync','import { renameSync, chmodSync')
table=table.replace('env: { PATH:', 'env: { ...extra, PATH:')
probe=(root/'cases.txt').read_text()
test=root/'probes.mts'
test.write_text(table+probe)
p=subprocess.run([ya/'node_modules/.bin/tsx',test],cwd=ya)
raise SystemExit(p.returncode)

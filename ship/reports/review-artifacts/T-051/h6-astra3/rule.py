from pathlib import Path
import subprocess
scratch=Path(__file__).resolve().parent
source=Path('infra/server/yaarian.sh').resolve()
table=Path('scripts/server-command.test.ts').read_text()
table=table.replace('../../../data/h6/', './').replace('../infra/server/yaarian.sh',source.as_uri())
target=scratch/'rule.test.mts'
target.write_text(table.split('describe("yaarian.sh"')[0]+(scratch/'probes.ts').read_text()+(scratch/'rule.ts').read_text())
exit(subprocess.run(['npx','--no-install','tsx','--test',str(target)]).returncode)

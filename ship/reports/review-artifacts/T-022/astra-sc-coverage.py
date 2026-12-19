# Run in projects/yaarian after frozen install. Pass pnpm audit signatures stdout as argv[1].
from pathlib import Path
import json,re,sys,yaml
tool,app=yaml.safe_load_all(Path('pnpm-lock.yaml').read_text())
installed=set()
for pattern in ['*/node_modules/*/package.json','*/node_modules/@*/*/package.json']:
 for f in Path('node_modules/.pnpm').glob(pattern):
  if any(x.is_symlink() for x in [f,*f.parents]):continue
  m=json.loads(f.read_text())
  ident=m['name']+'@'+m['version']
  assert ident in app['packages'],ident
  installed.add(ident)
  for k in ['preinstall','install','postinstall']:
   if k in m.get('scripts',{}):print('declared',ident,k)
report=Path(sys.argv[1]).read_text()
verified=int(re.search(r'(\d+) packages have verified registry signatures',report)[1])
print('Installed distinct registry name@version',len(installed),'verified',verified)
assert verified>=len(installed),'Native audit cannot cover all installed versions'

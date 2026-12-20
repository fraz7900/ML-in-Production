# Run from projects/yaarian. Test parser inputs in memory only.
from pathlib import Path
import yaml,subprocess,json
s=Path('pnpm-lock.yaml').read_text()
variant=s.replace('\n  fsevents@2.3.3:\n','\n  fsevents@2.3.3: # optional\n',1)
assert s!=variant and list(yaml.safe_load_all(s))==list(yaml.safe_load_all(variant))
def read(text):
 return json.loads(subprocess.check_output(['node','--input-type=module','-e',"""
import {readFileSync} from 'node:fs'
import {lockEntries} from './scripts/verify-lock-signatures.mjs'
console.log(JSON.stringify(lockEntries(readFileSync(0,'utf8')).map(e=>e.name+'@'+e.version)))
"""],input=text,text=True))
before,after=read(s),read(variant)
print('equal YAML documents, verifier entries',len(before),len(after),'omitted',sorted(set(before)-set(after)))
assert before==after,'same lock data must have same signature coverage or be explicitly rejected'

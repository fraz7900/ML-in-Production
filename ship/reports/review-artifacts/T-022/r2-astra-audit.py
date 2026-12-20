# Run in projects/yaarian with the numbered evidence directory as argv[1] and TREE set to retained hoisted scratch.
import yaml,json,re,hashlib,subprocess,sys
from pathlib import Path as P
A=P(sys.argv[1])
def node(s):return json.loads(subprocess.check_output(['node','--input-type=module','-e',s]))
lock=P('pnpm-lock.yaml').read_text()
docs=list(yaml.safe_load_all(lock))
actual=node("""import {lockEntriesByDocument} from './scripts/verify-lock-signatures.mjs'
import {readFileSync} from 'node:fs'
console.log(JSON.stringify(lockEntriesByDocument(readFileSync('pnpm-lock.yaml','utf8'))))""")
if lock.startswith("---") and actual[0]==[]:print("ignored empty leading bucket");actual=actual[1:]
assert len(docs)==len(actual)==2
for i,(doc,entries) in enumerate(zip(docs,actual)):
 expect={k:v['resolution']['integrity'] for k,v in doc['packages'].items()}
 assert len(expect)==len(entries)
 assert expect=={r['name']+'@'+r['version']:r['integrity'] for r in entries}
 print('document',i,'all identities and integrities equal',len(entries))
approved=set(re.findall(r'^  (\S+) was published',(A/'02-pnpm-import.txt').read_text(),re.M))|set((A/'12-experiment-extra-68-young-versions.txt').read_text().splitlines())
assert len(approved)==169 and sorted(approved)==P('scripts/approved-release-age-exclude.txt').read_text().splitlines()
assert sorted(approved)==sorted(yaml.safe_load(P('pnpm-workspace.yaml').read_text())['minimumReleaseAgeExclude'])
print('approved lists both match',len(approved))
isolated=set()
for pattern in ['*/node_modules/*/package.json','*/node_modules/@*/*/package.json']:
 for p in P('node_modules/.pnpm').glob(pattern):
  if any(f.is_symlink() for f in [p,*p.parents]):continue
  d=json.loads(p.read_text())
  isolated.add(d['name']+'@'+d['version'])
assert len(isolated)==1039 and isolated<=set(expect)
sets=[]
for fn in ['13-npm-base-audit.json','14-pnpm-hoisted-audit.json']:
 audit=json.loads((A/fn).read_text())
 assert not audit['missing'] and not audit['invalid']
 versions=[p['name']+'@'+p['version'] for p in audit['verified']]
 prov=[v for v,p in zip(versions,audit['verified']) if p.get('attestations',{}).get('provenance')]
 digest=hashlib.sha256(('\n'.join(sorted(set(prov)))+'\n').encode()).hexdigest()
 print(fn,'JSON verified rows',len(versions),'distinct',len(set(versions)),'provenance',len(prov),'distinct',len(set(prov)),digest)
 sets.append(set(prov))
assert set(versions)<=isolated
copies=node("import {installedCopies} from './scripts/npm-signature-parity.mjs';console.log(JSON.stringify(installedCopies(process.env.TREE+'/node_modules')))")
print('hoisted copies',len(copies),'distinct',len(set(copies)),'isolated outside hoisted',len(isolated-set(copies)),'reverse',len(set(copies)-isolated))
assert isolated==set(copies)
assert sets[0]-{'react@19.3.1'}==sets[1] and len(sets[0])==306
assert sets[0]==set((A/'13-npm-base-unique-attested.txt').read_text().splitlines())
exp=node("import {EXPECTED} from './scripts/npm-signature-parity.mjs';console.log(JSON.stringify(EXPECTED))")
assert exp==dict(auditedCopies=len(copies),signatureCopies=len(copies),attestedCopies=len(prov),attestedUniqueCount=len(set(prov)),attestedSha256=digest,installedDistinct=len(isolated))
print('D-081 checked, sole provenance omission react@19.3.1')


# Run from projects/yaarian with Python and PyYAML. Pass the numbered evidence directory.
import base64,collections,hashlib,json,pathlib,re,sys,subprocess,yaml
P=pathlib.Path
A=P(sys.argv[1])
def artifact(name):return (A/name).read_text()
base=json.loads(subprocess.check_output(['git','show','origin/main:projects/yaarian/package-lock.json']))['packages']
old={}
registry='https://' + '.'.join(['registry','npmjs','org'])+'/'
for k,d in base.items():
 if 'node_modules/' not in k or d.get('link'):continue
 key=d.get('name',k.split('node_modules/')[-1])+'@'+d['version']
 assert d['resolved'].startswith(registry) and old.setdefault(key,d['integrity'])==d['integrity']
tool,app=yaml.safe_load_all(P('pnpm-lock.yaml').read_text())
for doc in tool,app:
 assert {k.split('(')[0] for k in doc['snapshots']}==set(doc['packages'])
assert not app['packages'].keys()-old.keys() and old.keys()-app['packages'].keys()=={'react@19.3.1'}
assert all(old[k]==d['resolution']['integrity'] for k,d in app['packages'].items())
print('main',len(old),'app',len(app['packages']),'omitted react@19.3.1 only, identical common integrity, tool-only',len(tool['packages'].keys()-old.keys()))
cfg=yaml.safe_load(P('pnpm-workspace.yaml').read_text())
x=cfg['minimumReleaseAgeExclude']
first=set(re.findall(r'^  (\S+) was published',artifact('02-pnpm-import.txt'),re.M))
extra=set(artifact('12-experiment-extra-68-young-versions.txt').splitlines())
assert (len(first),len(extra),len(x))==(101,68,169) and first|extra==set(x) and set(x)<=app['packages'].keys()
print('D-045 + D-048 exact 101 + 68, no duplicate or unapproved entry')
assert cfg['minimumReleaseAge']==20160 and all(cfg[k] is True for k in ['minimumReleaseAgeStrict','ignoreScripts','strictDepBuilds','saveExact'])
assert cfg['allowBuilds']=={'esbuild':False,'@parcel/watcher':False,'fsevents':False}
assert cfg['peerDependencyRules']=={'allowedVersions':{'react-dom>react':'19.3.0'}}
docs=P('DEPENDENCIES.md').read_text()
exact=r'\d+\.\d+\.\d+(?:-[\w.-]+)?'
n_direct=0
for path,d in app['importers'].items():
 m=json.loads((P(path)/'package.json').read_text())
 section=docs.split('## '+('root' if path=='.' else path)+' (')[1].split('\n## ')[0]
 for kind in ['dependencies','devDependencies','optionalDependencies','peerDependencies']:
  assert m.get(kind,{}).keys()==d.get(kind,{}).keys()
  for n,v in m.get(kind,{}).items():
   dep=d[kind][n]
   assert dep['specifier']==v and f'| {n} | {v} |' in section,(n,v)
   if n=='@yaarian/shared':
    assert v=='workspace:*' and dep['version'].startswith('link:') and (P(path)/dep['version'][5:]).resolve()==P('packages/shared').resolve()
   else:assert re.fullmatch(exact,v) and dep['version'].split('(')[0]==v
   n_direct+=1
print('direct declarations matched including workspace links and docs',n_direct)
cache=P.home()/'.cache/pnpm/v12'
times={}
for doc in tool,app:
 for k,p in doc['packages'].items():
  n,v=k.rsplit('@',1)
  assert re.fullmatch(exact,v) and list(p['resolution'])==['integrity']
  sri=p['resolution']['integrity']
  assert sri.startswith('sha512-') and len(base64.b64decode(sri[7:],validate=True))==64
  for a in ['metadata-full','metadata']:
   f=cache/a/registry[:-1].replace(':','%3A').replace('//','+')/(n+'.jsonl')
   if not f.exists():continue
   with f.open('rb') as t:
    _,i,j=t.readline().split();t.read(int(i));meta=json.loads(t.read(int(j)));off=t.tell()
    match=next((l for l in meta['versions'] if l[0]==v),None)
    if not match:continue
    _,b,c=match;t.seek(off+b);z=json.loads(t.read(c))
    assert z['name']==n and z['version']==v and z['dist']['tarball'].startswith(registry) and z['dist']['integrity']==sri,k
    if v in meta.get('time',{}):times[k]=meta['time'][v]
    break
  else:raise ValueError(k)
 print('cached public registry name/version/tarball/sha512 matched',len(doc['packages']))
print('available dates',len(times),'excluded with dates',len(set(x)&times.keys()))
print("exclusion dates",min(times[k] for k in x),max(times[k] for k in x))
assert all("2026-12-05T16:33:27" < times[k] < "2026-12-18" for k in x)
pin='pnpm@11.29.0+sha512.'+base64.b64decode(tool['packages']['pnpm@11.29.0']['resolution']['integrity'][7:]).hex()
assert pin==json.loads(P('package.json').read_text())['packageManager']
print(pin)
sources=artifact('07-metro-module-list.txt').splitlines()
assert collections.Counter(s.split('\t')[0] for s in sources)==json.loads(artifact('07-metro-package-counts.json'))
print('Metro sources',len(sources),'react-dom/components-react',sum('react-dom' in s or 'components-react' in s for s in sources))
sets=[]
for file in ['13-npm-base-audit.json','14-pnpm-hoisted-audit.json']:
 d=json.loads(artifact(file));assert not d['missing'] and not d['invalid']
 vals=[p['name']+'@'+p['version'] for p in d['verified'] if p.get('attestations',{}).get('provenance')]
 s=set(vals);sets.append(s)
 digest=hashlib.sha256(('\n'.join(sorted(s))+'\n').encode()).hexdigest()
 print(file,'provenance copies',len(vals),'unique',len(s),digest)
 assert file.startswith('13-') or digest in P('scripts/npm-signature-parity.mjs').read_text()  # r2-opus adaptation: pnpm-set digest now in the .mjs
assert sets[0]-sets[1]=={'react@19.3.1'} and sets[1]<=sets[0]
assert sets[0]==set(artifact('13-npm-base-unique-attested.txt').splitlines())
assert sets[1]<=app['packages'].keys()
assert len(json.loads(artifact('13-npm-base-audit.json'))['verified'])==len(json.loads(artifact('14-pnpm-hoisted-audit.json'))['verified']), 'T-022 criterion 5 requires baseline attestation count'

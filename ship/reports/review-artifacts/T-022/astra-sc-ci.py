# Run at repo root, passing the pinned action dist/index.js as argv[1] (raw GitHub pnpm/action-setup at the SHA below).
import json,sys,pathlib,hashlib,re
p=pathlib.Path
action='73e46992e05b19abd31f2f3c20e0e7370d762115'
if 'pnpm/action-setup@'+action not in p('.github/workflows/yaarian.yml').read_text(): raise SystemExit('Recheck updated CI installer')
src=p(sys.argv[1]).read_bytes()
print(action,'dist/index.js sha256',hashlib.sha256(src).hexdigest())
code=src.decode()
pm=json.loads(p('projects/yaarian/package.json').read_text())['packageManager']
for fragment in ['i=A.packageManager','i.slice(5).split("+")[0]','i=JLe({version:e,packageJsonFile:n})','dependencies:{pnpm:"11.28.10"}','NX("npm",["ci"]','[m,"self-update",i]']:
 assert fragment in code
 print(fragment)
print('Node 24 path uses bootstrap 11.28.10 then selects',pm[5:].split('+')[0])
assert pm[5:].split('+')[0]==pm[5:], 'CI selector discards the committed SHA-512 before self-update'

from pathlib import Path
import os,subprocess,concurrent.futures,re
base=Path.cwd()
Path("old-executed.log").write_text("")
def run(name):
 r=subprocess.run(["../../node_modules/.bin/vitest","run","--config",str(base/"old-fault.mjs")],env=dict(os.environ,FAULT=name,NO_COLOR="1"),cwd="../../projects/yaarian/packages/shared",stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
 (base/("old-"+name+".txt")).write_text(r.stdout)
 count=Path("old-executed.log").read_text().splitlines().count(name)
 tests=re.search(r'Tests  .*',r.stdout)
 state="ERROR" if not count or not tests else "miss" if r.returncode==0 else "hit"
 print(name,count,state,tests[0] if tests else "-",flush=True)
with concurrent.futures.ThreadPoolExecutor(2) as pool:
 list(pool.map(run,sorted(set(Path("../contract-r5-author/loaded.txt").read_text().splitlines()))))

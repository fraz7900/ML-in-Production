import os,pathlib,subprocess
p=pathlib.Path
s=p(os.environ['TMPDIR'])
assert s.resolve() == (p.cwd()/'data/t019-1b-ar2').resolve()
assert subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()=='01434f113fe82d46ab299d721338e8b8911ca2d6'
b=s/'services/backend'
project=p('projects/yaarian').resolve()
if not b.exists():
 b.mkdir(parents=True)
 (s/'tsconfig.base.json').write_bytes((project/'tsconfig.base.json').read_bytes())
 subprocess.run(['git','archive','HEAD:projects/yaarian/services/backend'],stdout=open(s/'backend.tar','wb'),check=True)
 subprocess.run(['tar','-xf',s/'backend.tar','-C',b],check=True)
 if not (s/'node_modules').exists(): (s/'node_modules').symlink_to(project/'node_modules')
routes=b/'src/calls/routes.ts'
tests=b/'src/backend.test.ts'
def source(commit,path):
 return subprocess.check_output(['git','show',commit+':projects/yaarian/services/backend/'+str(path.relative_to(b))],text=True)
head=source('HEAD',routes)
def run(label,code,pattern='T-019.1b:'):
 routes.write_text(code)
 log=s/(label+'.log')
 with log.open('w') as out:
  rc=subprocess.run([s/'node_modules/.bin/vitest','run','src/backend.test.ts','-t',pattern,'--maxWorkers=1','--no-color'],cwd=b,env={**os.environ,'YAARIAN_DB_TESTS':'1'},stdout=out,stderr=out).returncode
 print(label,rc,*[line.strip() for line in log.read_text().splitlines() if 'Tests ' in line or ' FAIL ' in line],flush=True)
 for line in log.read_text().splitlines():
  if 'rejected {' in line: print(line[line.index('rejected {'):])
 return rc
probe=p(__file__).with_name('s1b-astra-probes.inc').read_text()
anchor='  // T-019.1b (join-check'
original=source('HEAD',tests)
assert original.count(anchor)==1
tests.write_text(original.replace(anchor,probe+anchor))
assert run('old',source('46afb3a',routes),'Astra: falsy|F-T-019-901')==1
assert run('fixed',head,'Astra: falsy|Astra: direct|F-T-019-90[13]|T-019.1b:')==0
mutant=head.replace('if (call.state !== "accepted") {','if (false) {').replace('fresh.state !== "accepted" || !created','!created')
assert run('ended-mutant',mutant,'Astra: direct|F-T-019-903')==1
deadline=head.replace('const fresh = await expireCall(db, services, deliver, call, await dbNow(db));','const fresh = call;',1)
assert run('deadline-mutant',deadline,'F-T-019-903')==1
multi=probe.replace('it("Astra: falsy rejected CreateRoom must not settle",async()=>','it.each([null,false,0,"",NaN])("Astra: falsy %s rejected CreateRoom must not settle",async(reason)=>').replace('Promise.reject(undefined)','Promise.reject(reason)')
tests.write_text(original.replace(anchor,multi+anchor))
assert run('other-falsy',head,'Astra: falsy')==0

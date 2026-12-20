import os,pathlib,subprocess
p=pathlib.Path
s=p(os.environ['TMPDIR'])
assert s.resolve() == (p.cwd()/'data/t019-1b-a').resolve()
assert subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()=='e6ea6d38804a0112fa8b1483794f1ee19e79d7a6'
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
tests.write_text(source('b92b7be',tests))
run('base',source('b92b7be^',routes))
run('head',head)
for name,x,y in [
 ('noSendSID','created, sent.sid','created, undefined'),
 ('noRepairSID','created, sent.sid','created, attempt.kind === "repair" ? undefined : sent.sid'),
 ('noProbeSID','pending, true, room.sid','pending, true, undefined'),
 ('noRepairNonce','attempt.nonce, sid ?? null','attempt.kind === "repair" ? null : attempt.nonce, sid ?? null'),
 ('mismatch','AND nonce = $2','AND $2::text IS NOT NULL'),
 ('notCreated',' || !created',''),
 ('accept','if (await roomCleanupPending(db, id)) throw','if (false) throw'),
 ('prepare','if (await roomCleanupPending(db, id)) {','if (false) {'),
 ('nonAccepted','if (call.state !== "accepted") {','if (false) {')]:
 assert x in head
 code=head.replace(x,y)
 if name=='nonAccepted': code=code.replace('fresh.state !== "accepted" || !created','!created')
 run(name,code)
routes.write_text(head)

tests.write_text(tests.read_text().replace('  // T-019.1b (join-check', (p(__file__).with_name('s1b-astra-probes.inc')).read_text()+'  // T-019.1b (join-check'))
run('ended-control',head,'Astra: direct')
run('ended-mutant',code,'Astra: direct')
run('review-head',head,'Astra:')
run('review-base',source('b92b7be^',routes),'Astra: (end|falsy|token)')
run('review-fix',head.replace('if (sent.error &&','if ("error" in sent &&').replace('const created = !sent.error;', 'const created = !("error" in sent);'),'Astra: falsy')
routes.write_text(head)

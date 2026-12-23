from pathlib import Path
import subprocess, shutil, tempfile, os, re
base=Path(__file__).resolve().parents[1]
y=base/'projects/yaarian'
backend=y/'services/backend'
tmp=Path(tempfile.mkdtemp(dir=base/'data',prefix='s4b-r2-run-'))
print(tmp,flush=True)
(tmp/'node_modules').symlink_to(y/'node_modules',target_is_directory=True)
work=tmp/'backend'
src=work/'src'
for folder in ('src','migrations','test-fixtures'):
    shutil.copytree(backend/folder,work/folder)
shutil.copyfile(backend/'package.json',work/'package.json')
def run(name,label,match=None,negative=False):
    cmd=[str(y/'node_modules/.bin/vitest'),'run','src/'+name+'.test.ts','--maxWorkers=1','--no-file-parallelism']
    if match: cmd+=['-t',match]
    for attempt in range(2):
        try:
            r=subprocess.run(cmd,cwd=work,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=75,
                             env={**os.environ,'NO_COLOR':'1','YAARIAN_DB_TESTS':'1'})
        except subprocess.TimeoutExpired:
            print(label,'timeout',flush=True)
            continue
        out=re.sub(r'\x1b\[[0-9;]*m','',r.stdout)
        (tmp/(label+str(attempt)+'.log')).write_text(out)
        ok=(r.returncode==1 and 'expect(leaks(response.body))' in out and 'expected true to be false' in out) if negative else (r.returncode==0 and 'passed' in out)
        print(label,'OK' if ok else 'CHECK',*[line.strip() for line in out.splitlines() if 'Tests ' in line or 'observations=' in line],flush=True)
        if not ok: print(out[-1050:],flush=True)
        if ok or not re.search('timeout|timed out',out,re.I): break
rooms='rooms-kind'
privacy='account-created-at-privacy'
scan='email-confirmed-at'
for name in (scan,privacy):
    f=src/(name+'.test.ts')
    f.write_bytes(subprocess.check_output(['git','show','b006ea5a:'+str((backend/'src'/f.name).relative_to(base))],cwd=base))
run(rooms,'rooms')
f=src/'rooms-kind.test.ts'
s=f.read_text()
s=s.replace('const first = visible(seen[0]![1]);','''const first = visible(seen[0]![1]);
    expect(first.statements.some(x=>x.includes("FROM calls"))).toBe(true);
    console.log("observations=",seen.length,"statements=",first.statements.length);''')
s=s.replace('const endings: Array<[string, Ending]> = [','''const endings: Array<[string, Ending]> = [
    ...(["hangup","blocked","time_up","lost","staff","legacy"] as const).map(k=>[k, async()=>{}] as [string,Ending]),''')
s=s.replace('const call = await practice();\n        const me = asker', '''const call = ending.startsWith("a ") ? await practice() : await practice({state:"ended",endKind:ending as any,endedAt:new Date(),...(ending==="time_up"?{plannedEndAt:new Date(Date.now()-1000)}:{})});
        const me = asker''')
s=s.replace('const reasons: Array<[CallRefusalReason, Ending]> = [','''const second: Seen = [];
    const reasons: Array<[CallRefusalReason, Ending]> = [''')
s=s.replace('expect(result.code).toBe(reason);','''expect(result.code).toBe(reason);
        if(asker==="callee"){
          const extra=await observed(call,await session(call.callee.accountId));
          expect(extra.code).toBe("other_session");
          second.push([reason,extra]);
        }''')
s=s.replace('expectOnePath(seen);\n  }, 60_000);','expectOnePath(seen); expectOnePath(second);\n  }, 60_000);')
s=s.replace('const swept =', 'await processInboxEvent(watched,event); expect(logged).toEqual(["kind_disabled"]); const swept =')
s=s.replace('  it("S4b-7:', '''  it("R2 lifecycle", async()=>{
    const call=await practice();
    const gate=stub.armProbe();
    const pending=ask(call,call.caller);
    await gate.entered;
    try{
      await hangUp(call,call.callee); await settled(call);
      await seedPracticeCall(suite.pool,call.caller.accountId,call.callee.accountId);
    } finally {gate.release();}
    expect(await pending).toEqual(refused("not_accepted"));
    expect(await ask(call,call.callee)).toEqual(refused("not_accepted"));
  });
  it("S4b-7:''')
f.write_text(s)
run(rooms,'extended','S4b-6|R2 lifecycle|S4b-8')
run(scan,'scan4b')
for name in (scan,privacy):
    f=src/(name+'.test.ts')
    shutil.copyfile(backend/'src'/f.name,f)
    run(name,name)
f=src/(privacy+'.test.ts')
original=f.read_text()
needle='for (const response of [own, theirs, discovery, updated]) {'
assert original.count(needle)==1
for reply in ('own','theirs','discovery','updated'):
    f.write_text(original.replace(needle,needle+'''
      if(response === '''+reply+''') response.body = JSON.stringify({...response.json(), synthetic: EMAIL_MARKER+"T03:04:05Z"});'''))
    run(privacy,'marker-'+reply,'is in no own-profile',True)

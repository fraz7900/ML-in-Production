from pathlib import Path
import subprocess, tempfile, shutil, os
root=Path(__file__).resolve().parents[1]
y=root/'projects/yaarian'
app=y/'apps/mobile'
base=Path(tempfile.mkdtemp(dir=root/'data',prefix='s3c-r2-'))
print(base,flush=True)
def run(cwd,label,*args):
    cmd=[str(y/'node_modules/.bin/jest'),'--maxWorkers=2','--cacheDirectory='+str(base/'cache'),*args]
    try:
        result=subprocess.run(cmd,cwd=cwd,env=dict(os.environ,TMPDIR=str(base)),stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=62)
    except subprocess.TimeoutExpired:
        print(label,'timeout',flush=True)
        return
    (base/(label+'.log')).write_text(result.stdout)
    print(label,result.returncode,'\n'.join(l for l in result.stdout.splitlines() if l.startswith(('FAIL','Tests:', 'Time:', 'Test Suites:', '  ● ', '    Expected','    Received')))[:1100],flush=True)
    if 'Tests:' not in result.stdout: print(result.stdout[:600])
def clone(name):
    dst=base/name
    for d in ('src','test-support'):
        shutil.copytree(app/d,dst/d)
    for f in ('App.tsx','package.json','tsconfig.json','app.json'):
        shutil.copyfile(app/f,dst/f)
    (dst/'node_modules').symlink_to(app/'node_modules',target_is_directory=True)
    (dst/'__tests__').mkdir()
    return dst
probe=clone('probe')
helpers=(app/'__tests__/t033-s3c-r1.test.ts').read_text().split('test("481:')[0]
extra=r"""
const permutations = [0,1].flatMap(i=>[0,1].map(leave=>[i,leave]));
for(const [i,leave] of permutations) {
  for(const mode of ["erase-first","retry-first","auto","read-finished","read-rejected"]) {
    for(const failure of [true,false]){
      test("482 "+[i,leave,mode,failure],async()=>{
        const p=phone(async()=>unanswered(),signedInAs(30));
        const s=p.storage;
        let broken=true,fail=false;
        const {getItem,setItem,deleteItem}=s;
        s.getItem=async k=>{ if(k===KEY && broken) throw Error("get");return getItem(k); };
        s.setItem=async (k,v)=>{ if(fail && k==="yaarian.cleanup") throw Error("set");return setItem(k,v); };
        s.deleteItem=async k=>{ if(fail && k===KEY) throw Error("del");return deleteItem(k); };
        const roots=[await p.show(),await p.show()];
        const start=roots[i].button("Sign in again"),retry=roots[1-i].button("Try again");
        const survivor=roots[1-leave];
        broken=false; fail=failure;
        const gate=deferred<void>();
        s.gates.set("get "+KEY,gate.promise);
        if(mode==="erase-first"){start();retry();}
        else if(mode==="auto") (await p.show()).leave();
        else retry();
        await flush();
        expect(s.gates.size).toBe(0);
        roots[leave].leave();
        if(mode==="read-finished"||mode==="read-rejected"){
          if(mode==="read-finished")gate.resolve();else gate.reject(Error("read"));
          await flush();start();
        }else{
          if(mode!=="erase-first")start();
          gate.resolve();
        }
        await flush(); await flush();
        const view=survivor.now();
        if(mode==="read-finished"){
          expect([!!view.session,p.renewals(),storedAccount(s)]).toEqual([true,1,sessionOf("A").accountId]);
        }else{
          expect([!!view.session,p.renewals()]).toEqual([false,0]);
          if(failure){
            const again=survivor.button("Try again");
            expect(storedAccount(s)).toBe(sessionOf("A").accountId);
            retry();start();(await p.show()).leave();await flush();
            expect(p.renewals()).toBe(0);
            fail=false;again();again();await flush();await flush();
          }
          expect([typeof survivor.now().onSubmit,survivor.now().busy,storedAccount(s),p.renewals()]).toEqual(["function",false,null,0]);
        }
        survivor.leave();
      });
    }
  }
  for(const outcome of ["fail-install","fail-request","fail-save","ok"]){
    test("481 "+[i,leave,outcome],async()=>{
      let posts=0;
      const result=deferred<Response>(),gate=deferred<void>();
      const p=phone(async()=>++posts===1?result.promise:registered());
      const roots=[await p.show(),await p.show()];
      const submit=roots.map(r=>r.now().onSubmit as Function);
      const auth=appOwnerFor(p.store,p.props).auth;
      p.storage.gates.set("get yaarian.installId",gate.promise);
      submit[i](REGISTER_FORM);submit[1-i](REGISTER_FORM);
      roots[leave].leave();
      const survivor=roots[1-leave];
      await auth.signOut();await auth.startOver();await flush();
      expect([survivor.now().busy,posts,p.storage.gates.size]).toEqual([true,0,0]);
      if(outcome==="fail-install")gate.reject(Error("install"));else gate.resolve();
      await flush();
      if(outcome!=="fail-install"){
        submit[1-i](REGISTER_FORM);await auth.signOut();await flush();
        expect([posts,survivor.now().busy]).toEqual([1,true]);
        if(outcome==="fail-save")p.storage.setItem=async()=>{throw Error("save")};
        result.resolve(outcome==="fail-request"?jsonResponse({error:"conflict"},409):registered());await flush();
      }
      if(outcome==="fail-install"||outcome==="fail-request"){
        expect(survivor.now().busy).toBe(false);
        survivor.submit();result.resolve(registered());await flush();
      }
      await auth.settled();
      expect(!!survivor.now().session).toBe(true);
      expect(auth.getView().saveStatus).toBe(outcome==="fail-save"?"failed":"saved");
      expect(posts).toBe(outcome==="fail-request"?2:1);
      survivor.leave();
    });
  }
}
"""
(probe/'__tests__/extra.test.ts').write_text(helpers+extra)
run(probe,'overlap')
real=base/'real'
real.mkdir()
prior=Path('/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-033/s3c-opus-r1')
for file in ('env.cjs','jest.config.cjs','harness.tsx','reactNative.tsx','p1-late401.test.tsx','p2-release.test.tsx','p3-moments.test.tsx','p4-waits.test.tsx'):
    (real/file).write_text((prior/file).read_text().replace('/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian',str(y)))
run(app,'real','--config',str(real/'jest.config.cjs'))
# Test whether the old tests notice a stray registration that drops its result, or a missing second sign-in.
for name,snippet,tests in [
    ('stray','if (this.view.state.kind === "loading") { const request = buildRegisterRequest(form, await this.store.getOrCreateInstallId()); if (request) await this.registerApi(request); return; }',['pr200-r3-d294','sessionActions']),
    ('skip','if (this.sessionEpoch > 1) return;',['sessionRenewCheck'])]:
    dst=clone(name)
    for test in tests:
        path=Path('__tests__')/(test+'.test.ts')
        shutil.copyfile(app/path,dst/path)
    f=dst/'src/session/authController.ts'
    src=f.read_text()
    key='async register(form: RegisterForm): Promise<void> {'
    assert src.count(key)==1
    f.write_text(src.replace(key,key+'\n    '+snippet))
    run(dst,name,'--verbose')
run(app,'mobile')

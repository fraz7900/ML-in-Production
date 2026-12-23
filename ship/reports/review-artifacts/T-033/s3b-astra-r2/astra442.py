from pathlib import Path
import shutil, subprocess, json, tempfile, os
root=Path(__file__).resolve().parent.parent
mobile=root/'projects/yaarian/apps/mobile'
d=Path(tempfile.mkdtemp(dir=root/'data',prefix='astra441-'))
print(d,flush=True)
for name in ['src','test-support']:
    shutil.copytree(mobile/name,d/name)
for name in ['App.tsx','package.json','app.json','tsconfig.json']:
    shutil.copy(mobile/name,d/name)
(d/'node_modules').symlink_to(mobile.parents[1]/'node_modules')
t=d/'__tests__'
t.mkdir()
def read(name):return (mobile/name).read_text()
def suite(name):return read('__tests__/'+name+'.test.ts')
rem=suite('sessionRemount')
probe=rem.split('test.each')[0]+r"""
import { SIGN_OUT_UNCONFIRMED_TEXT } from "../src/session/authController";
beforeEach(()=>{
  jest.useFakeTimers({now:BASE,doNotFake:["nextTick","setImmediate","queueMicrotask"]});
  jest.spyOn(AppState,"addEventListener").mockImplementation(()=>({remove:jest.fn()} as any));
});
afterEach(()=>{unmount();jest.useRealTimers()});
function roots(fetchImpl:any,empty=false){
 const storage=memoryStorage({"yaarian.installId":INSTALL_ID,...(empty?{}:{[KEY]:JSON.stringify(seed)})});
 const store=new SessionStore(storage,()=>INSTALL_ID);
 async function mount(){
   const r=mountShimmed(AppRoot as any,{origins:{http:"https://api.example.test",ws:"wss://api.example.test"},store,fetchImpl});
   r.render();await flush();return ()=> (r.render() as any).props;
 }
 return {storage,mount}
}
test("overlap across two roots",async()=>{
 const late=deferred<Response>();const signals:AbortSignal[]=[];
 const h=roots((url:string,init:RequestInit)=>{signals.push(init.signal!);return late.promise});
 await h.mount();expect(signals.length).toBe(1);unmount();jest.advanceTimersByTime(2000);await h.mount();
 const live=signals.filter(s=>!s.aborted).length;
 late.resolve(jsonResponse({expiresAt:iso(BASE+30*DAY)},200));await flush();
 expect(live).toBe(1);
});
test("outage across rebuilt roots",async()=>{
 let calls=0;const h=roots(async()=>{calls++;return unanswered()});
 for(let i=0;i<6;i++){await h.mount();unmount();jest.advanceTimersByTime(9000);await flush()}
 expect(calls).toBeLessThanOrEqual(4)
});
test("warning after signout across roots",async()=>{
 const late=deferred<Response>();let deletes=0;
 const h=roots(async(url:string,init:RequestInit)=>{if(init.method==="DELETE"){deletes++;return late.promise}return unanswered()});
 const old=await h.mount();old().onSignOut();await flush();expect(deletes).toBe(1);unmount();
 const fresh=await h.mount();expect(typeof fresh().onSubmit).toBe("function");
 late.resolve(await unanswered());await flush();expect(h.storage.data.has(KEY)).toBe(false);
 expect(fresh().error).toBe(SIGN_OUT_UNCONFIRMED_TEXT);
});
test("registration response after unmount",async()=>{
 const late=deferred<Response>();let sent=0;
 const h=roots(async()=>{sent++;return late.promise},true);
 const old=await h.mount();old().onSubmit(REGISTER_FORM);await flush();expect(sent).toBe(1);unmount();
 late.resolve(jsonResponse({...sessionOf("B"),ageAssurance:"declared"},201));await flush();
 expect(h.storage.data.has(KEY)).toBe(false);
});
test("already queued save before new load",async()=>{
 const h=roots(async(url:string)=>url.endsWith("/renew")?unanswered():jsonResponse({...sessionOf("B"),ageAssurance:"declared"},201),true);
 const gate=deferred<void>();h.storage.gates.set("set "+KEY,gate.promise);
 const old=await h.mount();old().onSubmit(REGISTER_FORM);await flush();expect(h.storage.log).toContain("set "+KEY);unmount();
 const fresh=await h.mount();gate.resolve();await flush();expect(fresh().scope.state).toBe("open");
});
test("pending registration across effect restart",async()=>{
 const h=app();const gate=deferred<any>();const reg=jest.fn(()=>gate.promise);
 const auth=new AuthController(h.store,reg);
 await auth.load();const sent=auth.register(REGISTER_FORM);await flush();expect(reg).toHaveBeenCalledTimes(1);
 auth.stop();await auth.load();await flush();const visibleBusy=auth.getView().busy;
 gate.resolve({...sessionOf("B"),ageAssurance:"declared"});await sent;
 expect(visibleBusy).toBe(false);
});
test("pending renewal across same controller restart",async()=>{
 const late=deferred<Response>();const h=app({seed,reply:()=>late.promise});
 await h.auth.load();await flush();h.auth.stop();await h.auth.load();await flush();
 const outstanding=h.sent.filter(req=>!req.init.signal?.aborted).length;
 late.resolve(await unanswered());await flush();
 expect(outstanding).toBe(1);
});
test.each([
 [401,{error:"unauthorized"},true],[401,{error:"unauthorized",extra:1},false],
 [401,{error:"bad_request"},false],[401,{},false],[403,{error:"unauthorized"},false],
 [401,"html",false],[401,null,false]
])("renew status %s body %j",async(status,body,ends)=>{
 let calls=0;const h=roots(async()=>++calls===1?(typeof body==="string"?new Response(body,{status}):jsonResponse(body,status)):jsonResponse({error:"unauthorized"},401));
 await h.mount();expect(h.storage.data.has(KEY)).toBe(!ends);
 jest.advanceTimersByTime(16000);await flush();expect(calls).toBe(ends?1:2);expect(h.storage.data.has(KEY)).toBe(false);
});
test("short visit after reconnect",async()=>{
 let online=false;const h=app({seed,reply:async()=>online?jsonResponse({expiresAt:iso(BASE+30*DAY)},200):unanswered()});
 await h.auth.load();await flush();h.clock.advance(5000);online=true;h.auth.onForeground();await flush();
 h.clock.advance(9000);await flush();expect(h.renewals()).toBe(1);
 h.clock.advance(2000);await flush();expect(h.renewals()).toBe(2);
});
test("two days behind with hourly visits",async()=>{
 const h=app({seed,reply:async()=>jsonResponse({expiresAt:iso(h.clock.nowMs+32*DAY)},200)});
 await h.auth.load();await flush();for(let i=0;i<48;i++){h.clock.advance(HOUR);h.auth.onForeground();await flush()}
 expect(h.renewals()).toBe(49);
});
"""
ctrl='src/session/authController.ts'
def variant(key,changes,tests=rem):
    files={'a':read('App.tsx'),'c':read(ctrl),'p':read('test-support/pr200.ts')}
    if key=='base':
        for k,name in [('a','App.tsx'),('c',ctrl)]:
            files[k]=subprocess.check_output(['git','show','825d2610:projects/yaarian/apps/mobile/'+name],cwd=root,text=True)
    for k,old,new in changes:
        if files[k].count(old)!=1:print("SKIPPED",key,old);return
        files[k]=files[k].replace(old,new)
    for name,source in [('App'+key+'.tsx',files['a']),('src/session/authController'+key+'.ts',files['c']),('test-support/pr200'+key+'.ts',files['p']),('__tests__/'+key+'.test.ts',tests)]:
        (d/name).write_text(source.replace('/session/authController"','/session/authController'+key+'"').replace('../App"','../App'+key+'"').replace('/test-support/pr200"','/test-support/pr200'+key+'"'))
variant('head',[],probe)
variant('base',[],probe.split('test.each')[0])
variant('clean',[])
for line in [
 ('noStop','a','auth.stop();',''),
 ('noClose','a','if (signedIn) scopes.current()?.close();',''),
 ('alwaysClose','a','if (signedIn) scopes','scopes'),
 ('watch','a','() => watchForeground(AppState, () => auth.onForeground())','() => {watchForeground(AppState, () => auth.onForeground());}'),
 ('store','a','store={deviceSessionStore}','store={new SessionStore()}'),
 ('stopped','c','this.stopped = true;',''),
 ('counter','c','this.stops += 1;',''),
 ('epoch','c','this.sessionEpoch += 1; // a restore','// a restore'),
 ('loading','c','this.loading = null; // so the next','// so the next'),
 ('reset','c','this.resetRenewal();\n  }','\n  }'),
 ('cancel','c','this.cancelCheck();\n    this.renewAttempt','this.renewAttempt'),
 ('attempt','c','this.renewAttempt = null;\n    this.lastRenewAttempt','this.lastRenewAttempt'),
 ('last','c','this.lastRenewAttempt = null;',''),
 ('restart','c','this.stopped = false;',''),
 ('success','c','this.stops !== stops || result','result'),
 ('failure','c','if (this.stops !== stops) return;\n      // Only','// Only'),
 ('early','c','request === null || this.stops !== stops','request === null'),
 ('late','c','if (this.stops !== stops) return; // a copy','// a copy'),
 ('error','c','if (this.stops !== stops) return;\n      this.update','this.update'),
 ('fg','c','this.stopped || this.sessionApi','this.sessionApi'),
 ('reject','c','this.stopped || this.view','this.view'),
 ]:variant(line[0],[line[1:]])
for key,old,new,test in [
 ('days','29 * DAY_MS','20 * DAY_MS','pr200-proofs'),
 ('rate','15 * 1000','10 * 1000','sessionRenewRate'),
 ('any401',' && failure.code === "unauthorized"','','t033-s3b-opus-r2-loss'),
 ('no401','failure.status === 401 && failure.code','false && failure.code','pr200-r3-d294'),
 ('ignoreDate',' && nowMs - dateMs < last.waitMs','','pr200-r3-d294'),
 ('ignoreElapsed','elapsedMs - last.elapsedMs < last.waitMs && ','','pr200-r3-d294'),
 ('noRetry','this.checkAgainLater();','','sessionRenewCheck')
 ]:variant(key,[('c',old,new)],suite(test))
env=dict(os.environ,TMPDIR=str(d),CI='true')
jest=mobile.parents[1]/'node_modules/.bin/jest'
for label,cwd in [('scratch',d),('mobile',mobile)]:
    log=d/(label+'.log')
    with log.open('w') as out:
        res=subprocess.run([jest,'--maxWorkers=2','--cacheDirectory',str(d/'cache'),'--json','--outputFile',str(d/(label+'.json'))],cwd=cwd,env=env,stdout=out,stderr=out,timeout=75)
    print(label,res.returncode,log.read_text()[-480:],flush=True)
    if not (d/(label+'.json')).exists():print(log.read_text()[:800]);continue
    for r in sorted(json.loads((d/(label+'.json')).read_text())['testResults'],key=lambda x:x['name']):
        if label=='mobile' and r['status']=='passed':continue
        fails=[a for a in r['assertionResults'] if a['status']=='failed']
        print(Path(r['name']).name,len(r['assertionResults']),[a['title'][:43] for a in fails][:5])
        if not r['assertionResults']:print(r['message'][:290])
        if Path(r['name']).stem in ['head.test','base.test']:
            for a in fails:print(a['failureMessages'][0][:230])

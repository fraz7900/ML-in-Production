from pathlib import Path
import subprocess, shutil, tempfile, os
root = Path(__file__).resolve().parents[1]
mob = root/'projects/yaarian/apps/mobile'
scratch = Path(tempfile.mkdtemp(prefix="s3c-astra-",dir=root/'data'))
print(scratch,flush=True)
env = dict(os.environ,TMPDIR=str(scratch))
def run(folder, name, *args):
    cmd=[str(root/'projects/yaarian/node_modules/.bin/jest'),'--maxWorkers=2','--cacheDirectory='+str(scratch/'cache'),*args]
    out=subprocess.run(cmd,cwd=folder,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=65)
    (scratch/(name+'.log')).write_text(out.stdout)
    print(name,out.returncode, '\n'.join(x for x in out.stdout.splitlines() if x.startswith(('FAIL','  ●','Tests:','Test Suites:','Time:','    Expected','    Received','    - ','    + '))),flush=True)
    if 'Tests:' not in out.stdout or 'Tests:       0 total' in out.stdout: print(out.stdout[:1100])
def copy(name):
    folder=scratch/name
    for item in ['src','test-support','__tests__']:
        shutil.copytree(mob/item,folder/item)
    for item in ['package.json','App.tsx','app.json','tsconfig.json']:
        shutil.copyfile(mob/item,folder/item)
    (folder/'node_modules').symlink_to(mob/'node_modules',target_is_directory=True)
    return folder
helper=(mob/'__tests__/sessionRemount.test.ts').read_text().split('test("421/443')[0]
cases=r"""
function action(screen:any,label:string) {
  const child=screen.now().children.find((el:any)=>el.props.label===label);
  expect(child).toBeDefined();
  return child.props.onPress;
}
test("two enabled submissions before either root rerenders",async()=>{
  const a=deferred<Response>(), b=deferred<Response>();
  let posts=0;
  const p=phone(async()=>++posts===1?a.promise:b.promise);
  const one=await p.show(), two=await p.show();
  const left=one.now(),right=two.now();
  expect([left.busy,right.busy]).toEqual([false,false]);
  left.onSubmit(REGISTER_FORM); right.onSubmit(REGISTER_FORM);
  await flush();
  b.resolve(jsonResponse({error:"conflict"},409)); await flush();
  const busy=[one.now().busy,two.now().busy];
  a.resolve(registered());await flush();
  expect({posts,busy,signed:[!!one.now().session,!!two.now().session]}).toEqual({posts:1,busy:[true,true],signed:[true,true]});
});
test("slow restore with overlapping roots and retry after failure",async()=>{
  const p=phone(async()=>unanswered(),signedInAs(30));
  const gate=deferred<void>();
  p.storage.gates.set("get "+KEY,gate.promise);
  const one=await p.show(),two=await p.show();one.leave();
  expect(p.storage.log.filter(x=>x==="get "+KEY)).toHaveLength(1);
  gate.reject(Error("read"));await flush();
  const three=await p.show();
  const retry=action(two,"Try again"),again=action(three,"Try again");
  retry();again();await flush();
  expect(p.renewals()).toBe(1);
  expect(two.now().scope).toBe(three.now().scope);
  expect(three.now().session.accountId).toBe(sessionOf("A").accountId);
  expect(p.storage.log.filter(x=>x==="get "+KEY)).toHaveLength(2);
});
test("overlapping storage error actions with a failed erase",async()=>{
  const p=phone(async()=>unanswered(),signedInAs(30));
  const get=p.storage.getItem, set=p.storage.setItem,del=p.storage.deleteItem;
  let unreadable=true;
  p.storage.getItem=async k=>{if(unreadable && k===KEY)throw Error("read");return get(k)};
  const one=await p.show(),two=await p.show();
  const erase=action(one,"Sign in again"),retry=action(two,"Try again");
  unreadable=false;
  p.storage.setItem=async(k,v)=>{if(k==="yaarian.cleanup")throw Error("write");return set(k,v)};
  p.storage.deleteItem=async k=>{if(k===KEY)throw Error("erase");return del(k)};
  erase();retry();await flush();await flush();
  expect({first:!!one.now().session,second:!!two.now().session,renewals:p.renewals()}).toEqual({first:false,second:false,renewals:0});
});
test("two signouts and remount during slow erase + retry",async()=>{
  let deletes=0;
  const p=phone(async(_,init)=>{if(init.method==="DELETE")deletes++; return unanswered()},signedInAs(30));
  const one=await p.show(),two=await p.show();
  const left=one.now().onSignOut,right=two.now().onSignOut;
  const gate=deferred<void>();
  p.storage.gates.set("delete "+KEY,gate.promise);
  left();right();await flush();one.leave();two.leave();
  const three=await p.show();
  gate.reject(Error("erase"));await flush();
  action(three,"Try again")();await flush();
  expect([deletes,p.renewals(),storedAccount(p.storage),three.now().error]).toEqual([1,1,null,SIGN_OUT_UNCONFIRMED_TEXT]);
});
test("one submit before slow install read, sign out during slow save",async()=>{
  const read=deferred<void>(),write=deferred<void>();
  let posts=0;
  const p=phone(async(url,init)=>{if(init.method==="DELETE")return unanswered();posts++;return registered()});
  p.storage.gates.set("get yaarian.installId",read.promise);p.storage.gates.set("set "+KEY,write.promise);
  const one=await p.show();one.submit();one.leave();
  const two=await p.show();expect(two.now().busy).toBe(true);
  read.resolve();await flush();
  expect(two.now().noticeTone).toBe("info");two.signOut();two.leave();
  const three=await p.show();write.resolve();await flush();await flush();
  expect([posts,storedAccount(p.storage),three.now().error]).toEqual([1,null,SIGN_OUT_UNCONFIRMED_TEXT]);
});
test("sign-out synchronous on registration publish",async()=>{
  const p=phone(async(_,init)=>init.method==="DELETE"?unanswered():registered());
  const auth=new (require("../src/session/authController").AuthController)(p.store,async()=>({...sessionOf("B"),ageAssurance:"declared"}));
  await auth.load();
  auth.subscribe(()=>{if(auth.token())void auth.signOut()});
  await auth.register(REGISTER_FORM);await flush();
  expect(auth.getView().state.kind).toBe("signedOut");
  expect(storedAccount(p.storage)).toBeNull();
});
"""
extra=r"""
test("refuse a changed origin even when the options object is reused",async()=>{
  const p=phone(async()=>unanswered());
  const {appOwnerFor}=require("../src/session/appOwner");
  const connection={origins:{...ORIGINS},fetchImpl:p.props.fetchImpl};
  appOwnerFor(p.store,connection);
  connection.origins.ws="wss://other.example.test";
  expect(()=>appOwnerFor(p.store,connection)).toThrow();
});
"""
run(mob,'suite')
for name in ['head','base']:
    f=copy(name)
    if name=='base':
        for rel in ['App.tsx','src/session/authController.ts','src/api/client.ts']:
            (f/rel).write_bytes(subprocess.check_output(['git','show','9ff34574:projects/yaarian/apps/mobile/'+rel],cwd=root))
    (f/'__tests__/astra.test.ts').write_text(helper+cases+(extra if name=='head' else ''))
    run(f,name,'--runTestsByPath','__tests__/astra.test.ts')
for label,path,old,new,test in [
('foreground','src/session/appOwner.ts','if (shown) return auth.onForeground();','if (shown) return;','sessionRemount'),
('status','src/api/client.ts','? errorCodeFromBody(await readJson(response)) :','? "unauthorized" :','t033-s3b-opus-r3-replies'),
('reset','src/session/authController.ts','this.renewAttempt = null;','', 'sessionRemount'),
('watch','App.tsx','() => watchForeground(AppState','() => void watchForeground(AppState','sessionRemount'),
('scope','App.tsx','() => screenShown()', '() => {screenShown();return ()=>scopes.current()?.close()}', 't033-s3b-opus-r3-remount')]:
    f=copy(label)
    src=(f/path).read_text()
    assert old in src
    (f/path).write_text(src.replace(old,new,1))
    run(f,label,'--runTestsByPath','__tests__/'+test+'.test.ts')


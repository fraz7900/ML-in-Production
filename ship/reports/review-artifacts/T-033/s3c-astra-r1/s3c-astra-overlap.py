from pathlib import Path
import tempfile, os, subprocess
root=Path(__file__).resolve().parents[1]
mob=root/'projects/yaarian/apps/mobile'
scratch=Path(tempfile.mkdtemp(prefix="s3c-overlap-",dir=root/'data'))
print(scratch,flush=True)
env=dict(os.environ,TMPDIR=str(scratch),npm_config_cache=str(scratch/'npm'),EXPO_NO_TELEMETRY='1',EXPO_OFFLINE='1',CI='1')
def run(folder,name,*tests):
    args=[str(root/'projects/yaarian/node_modules/.bin/jest'),'--runInBand','--cacheDirectory='+str(scratch/'jest'),'--runTestsByPath',*['__tests__/'+t+'.test.ts' for t in tests]]
    res=subprocess.run(args,cwd=folder,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=65)
    (scratch/(name+'.log')).write_text(res.stdout)
    print(name,res.returncode,res.stdout[:1800],res.stdout[-210:],flush=True)
# Use the same helper and storage model as the first probe. Only the initiating screen remains.
import shutil
def copy(name):
    folder=scratch/name
    for item in ['src','test-support','__tests__']:
        shutil.copytree(mob/item,folder/item)
    for item in ['package.json','App.tsx','app.json','tsconfig.json']:
        shutil.copyfile(mob/item,folder/item)
    (folder/'node_modules').symlink_to(mob/'node_modules',target_is_directory=True)
    return folder
helper=(mob/'__tests__/sessionRemount.test.ts').read_text().split('test("421/443')[0]
cases=(root/'data/s3c-astra-check.py').read_text().split('cases=r"""')[1].split('"""')[0]
narrow=cases.split('test("slow restore')[0]+ 'test("overlapping storage'+cases.split('test("overlapping storage')[1].split('test("two signouts')[0]
narrow=narrow.replace('right.onSubmit(REGISTER_FORM);','right.onSubmit(REGISTER_FORM);two.leave();').replace('erase();retry();','erase();retry();two.leave();')
narrow=narrow.replace('const busy=[one.now().busy,two.now().busy];','const busy=one.now().busy;').replace('expect({posts,busy,signed:[!!one.now().session,!!two.now().session]}).toEqual({posts:1,busy:[true,true],signed:[true,true]});','expect({busy,signed:!!one.now().session}).toEqual({busy:true,signed:true});')
narrow=narrow.replace('second:!!two.now().session,','').replace('second:false,','')
for name in ['base','head']:
    f=copy(name)
    if name=='base':
        for rel in ['App.tsx','src/session/authController.ts','src/api/client.ts']:
            (f/rel).write_bytes(subprocess.check_output(['git','show','9ff34574:projects/yaarian/apps/mobile/'+rel],cwd=root))
    (f/'__tests__/astra-overlap.test.ts').write_text(helper+narrow)
    run(f,name,'astra-overlap')
run(mob,'retry','generatedConfig','releaseBundle')


from common import *
import shutil
prefix='yaarian-backend:h14-rev2-a-'
def compile_head():
    # Copy tracked source to scratch to leave pre-existing dist files alone.
    root=D/'build'
    for name in run(['git','ls-files','tsconfig.base.json','services/backend','packages/shared']).splitlines():
        if not name.endswith(('.ts','.json')): continue
        dst=root/name
        dst.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(Y/name,dst)
    if not (D/'node_modules').exists(): (D/'node_modules').symlink_to(Y/'node_modules',target_is_directory=True)
    backend=root/'services/backend'
    shared=root/'packages/shared'
    mods=backend/'node_modules/@yaarian'
    mods.mkdir(exist_ok=True,parents=True)
    if not (mods/'shared').exists(): (mods/'shared').symlink_to(shared,target_is_directory=True)
    buildenv=dict(env,PATH=str(Y/'node_modules/.bin')+':'+env['PATH'],NODE_OPTIONS='--max-old-space-size=650',npm_config_cache=str(D/'npm-cache'),npm_config_ignore_scripts='true')
    p=sp.run(['npm','run','build'],env=buildenv,cwd=backend,capture_output=True,text=True,timeout=90)
    if p.returncode:
        print([l[:140] for l in p.stdout.splitlines() if 'error TS' in l][:4])
        raise RuntimeError('build failed')
    print('built head',flush=True)
built=[]
def build(case):
    image=prefix+case
    assert not run(['docker','image','ls','-q',image])
    folder=D/('context-'+case)
    folder.mkdir(exist_ok=True)
    shutil.copytree(D/'build/services/backend/dist',folder/'dist',dirs_exist_ok=True)
    (folder/'dist/trial.txt').write_text(case)
    if case=='bad':
        # Broken distribution with missing compiled entry point contents.
        (folder/'dist/index.js').write_text('process.exit(1);\n')
    (folder/'Dockerfile').write_text('FROM yaarian-backend:t051-h9a\nCOPY dist /app/services/backend/dist\n')
    for path in [folder/'dist',*(folder/'dist').rglob('*')]:
        path.chmod(0o755 if path.is_dir() else 0o644)
    run(['docker','build','--network','none','--pull=false','-t',image,str(folder)])
    built.append(image)
    print('built',image,flush=True)
    return image
def discard():
    for image in built:
        run(['docker','image','rm',image])
        assert not run(['docker','image','ls','-q',image])
    print('trial image tags gone',flush=True)

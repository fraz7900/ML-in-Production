from pathlib import Path
import shutil,os,subprocess as sp,tarfile
dest=Path('data/j5-s')
src=Path('projects/yaarian')
for ref,paths in [('HEAD',[str(src)]),('5327c9ca',[str(src/'services/backend/migrations')])]:
 p=sp.Popen(['git','archive',ref,*paths],stdout=sp.PIPE)
 with tarfile.open(fileobj=p.stdout,mode='r|') as t:t.extractall(dest/ref,filter='data')
 assert p.wait()==0
def skip(d,files):
 return [f for f in files if (Path(d)/f).is_symlink() or f in ['.cache','.vite','.vite-temp']]
for mod in ['node_modules','apps/mobile/node_modules','services/backend/node_modules']:
 shutil.copytree(src/mod,dest/'HEAD'/src/mod,ignore=skip)
os.chdir(dest/'HEAD'/src)
sp.run(['node','node_modules/typescript/bin/tsc','-p','packages/shared/tsconfig.build.json'],check=True)
shutil.copytree('packages/shared','node_modules/@yaarian/shared',ignore=skip)

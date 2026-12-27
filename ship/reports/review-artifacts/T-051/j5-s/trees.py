import os,subprocess as s,collections
from pathlib import Path
scratch=Path('data/j5-s').absolute()
def git(*args):return s.check_output(['git',*args],text=True).strip()
os.environ['GIT_ALTERNATE_OBJECT_DIRECTORIES']=git('rev-parse','--git-path','objects')
(scratch/'objects').mkdir(exist_ok=True)
os.environ['GIT_OBJECT_DIRECTORY']=str(scratch/'objects')
for merge in 'c1b0c497 701b94a2 7963f572 75dd7ff0 51428ddf e01c88f9'.split():
 a,b=git('show','-s','--format=%P',merge).split()
 auto=s.run(['git','merge-tree','--write-tree','--name-only',a,b],capture_output=True,text=True)
 assert auto.returncode in [0,1],auto.stderr
 tree=auto.stdout.splitlines()[0]
 diff=git('diff','--name-only',tree,merge).splitlines()
 print(merge,a[:8],b[:8],auto.returncode,len(diff),diff if merge!='75dd7ff0' else 'ours')
 (scratch/(merge+'.diff')).write_text(git('diff',tree,merge))
def tree(ref):
 return {p:v for v,p in (l.split('\t',1) for l in git('ls-tree','-r',ref).splitlines())}
assert tree('acbbdab6')==tree('fdbfc5f8')
assert tree('701b94a2')==tree('7963f572')==tree('75dd7ff0')
git('merge-base','--is-ancestor','5406ee07','701b94a2')
parts={r:tree(r) for r in 'e13b55f1 b5934c49 aff002ca c137fb0e 5327c9ca'.split()}
end=tree('HEAD')
for r,files in parts.items():
 why=collections.defaultdict(list)
 for p in sorted(set(files)|set(end)):
  if files.get(p)!=end.get(p):
   why[','.join(k for k,f in parts.items() if f.get(p)==end.get(p)) or 'manual'].append(p)
 print(r,{k:len(v) for k,v in why.items()},why['manual'])
 (scratch/(r+'.tsv')).write_text(''.join(f'{p}\t{key}\n' for key,v in why.items() for p in v))
for ref,path in [('4967cfd0','packages/shared'),('701b94a2','services/backend'),('aff002ca','services/backend/src/staff'),('c137fb0e','apps/mobile')]:
 print(ref,path,git('diff','--name-only',ref,'HEAD','--','projects/yaarian/'+path))

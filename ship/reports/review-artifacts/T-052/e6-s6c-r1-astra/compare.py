import subprocess as sp,re
def git(*args): return sp.check_output(['git',*args],text=True)
def changes(a,b):
 out={}
 for f in git('diff','--name-only',a,b).splitlines():
  out[f]=[l for l in git('diff','--no-color','-U0',a,b,'--',f).splitlines() if l.startswith(('+','-')) and not l.startswith(('+++','---'))]
 return out
for label,a,b,c,d in [
 ('S5','cf570e02','aff97431','92439e08','14b8751b'),
 ('S6c','3856cd4b','a3558091','14b8751b','c5d0b7b2'),
 ('S6a1','3856cd4b','96d00d4c','c5d0b7b2','ff8bb957'),
 ('S6a2','96d00d4c','be5f65dd','ff8bb957','769f9c26')]:
 print(label,git('show','-s','--format=%H %P',d).strip())
 old,new=changes(a,b),changes(c,d)
 for f in sorted(old.keys()|new.keys()):
  x,y=old.get(f,[]),new.get(f,[])
  if x==y: print(f,len(y),'identical');continue
  if not y and label=='S6c' and f.endswith(('lock-sites.ts','lock-sites.erase-key.test.ts')):
   assert git('show',b+':'+f)==git('show',c+':'+f)
   print(f,len(x),'already present, identical blob');continue
  print(f,'MISMATCH',x,y)
 print("overlap with changed base",set(new)&set(git('diff','--name-only',a,c).splitlines()))
 print('combined diff',git('show','--cc','--format=',d)[:400])

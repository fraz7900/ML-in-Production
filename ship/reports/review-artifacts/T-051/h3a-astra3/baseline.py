from pathlib import Path
import subprocess,time
s=Path(__file__).resolve().parent
lock=['flock','-w','7000','/tmp/yaarian-tests-a.lock']
def run(name,cmd,cwd='.',locked=False):
    result=subprocess.run(([] if locked else lock)+cmd,cwd=cwd,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    (s/(name+'.txt')).write_text(result.stdout+'\nexit '+str(result.returncode)+'\n')
    print(name,result.returncode,result.stdout[-900:],flush=True)
    if result.returncode and name not in ['typecheck','lint']:
        raise RuntimeError(name)
if __name__=='__main__':
    run('920',['python3',s/'F-T-051-920.py'],locked=True)
    for ms in (65,90,115,140):
        run('907-'+str(ms),['python3',s/'F-T-051-907.py','3',str(ms),'12'])
    run('stock',['npm','run','try:server-set','--','yaarian-backend:t051-h3a'],'projects/yaarian')
    for name in ('typecheck','lint'):
        run(name,['npm','run',name],'projects/yaarian')

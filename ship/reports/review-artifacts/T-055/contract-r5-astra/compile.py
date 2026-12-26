import subprocess
from pathlib import Path
for name,count in [('built',20),('literals',26),('android',1),('control',1)]:
 if name!='android':assert len(Path(name+'.js').read_text().splitlines())==count
 p=subprocess.run(['../../projects/yaarian/node_modules/hermes-compiler/hermesc/linux64-bin/hermesc','-O','-emit-binary','-out',name+'.js.hbc',name+'.js'],capture_output=True,text=True)
 print(name,count,p.returncode,p.stderr.strip())
 assert (p.returncode!=0)==(name=='control')

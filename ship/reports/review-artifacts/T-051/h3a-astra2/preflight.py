"""Deterministically stop while the docker version check is pending. No container commands."""
import subprocess,signal,os,shutil,time
from pathlib import Path
s=Path(__file__).resolve().parent
folder=s/'preflight'
folder.mkdir(exist_ok=True)
docker=folder/'docker'
docker.write_text("""#!/usr/bin/env python3
import sys,time,subprocess
from pathlib import Path
assert sys.argv[1:]==['compose','version']
subprocess.run(["""+repr(shutil.which('docker'))+""",'compose','version'],check=True)
Path(__file__).with_suffix('.ok').touch()
time.sleep(8)
""")
docker.chmod(0o700)
mark=folder/'docker.ok'
now=time.time()
p=subprocess.Popen(['node','data/h3a-astra2/fresh/projects/yaarian/scripts/try-server-set.ts','yaarian-backend:t051-h3a'],env=dict(os.environ,PATH=str(folder)+':'+os.environ['PATH']),stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
while not mark.exists() or mark.stat().st_mtime < now:
    if p.poll() is not None or time.time()-now>6: raise RuntimeError(p.communicate())
    time.sleep(.02)
p.send_signal(signal.SIGINT)
output=p.communicate()[0]
print(output)
(s/'preflight.txt').write_text(output)
assert 'stopped by SIGINT' in output and 'missing: docker' not in output

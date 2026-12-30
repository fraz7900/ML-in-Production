"""Run from repo root under flock with Node 24 and all three local images.
python3 thisfile.py interrupt   # F-T-051-847
python3 thisfile.py missing     # F-T-051-848
Only starts the script's private project. Takes down leftovers before asserting.
Use agent-scratch-clean on the printed scratch directory afterwards.
"""
import os, re, shutil, signal, subprocess, sys, tempfile, time
from pathlib import Path

case = sys.argv[1]
assert case in ('interrupt', 'missing')
base = Path(tempfile.mkdtemp(dir='data/h3a-astra2', prefix='h3a-test-')).resolve()
print(base, flush=True)
app = base/'projects/yaarian'
(app/'scripts').mkdir(parents=True)
shutil.copytree('projects/yaarian/infra/server', app/'infra/server')
entry = app/'scripts/try-server-set.mts'
shutil.copyfile('projects/yaarian/scripts/try-server-set.ts', entry)
env = os.environ.copy()
if case == 'missing':
    (base/'docker').symlink_to(shutil.which('docker'))
    env['PATH'] = str(base)
p = subprocess.Popen([shutil.which('node'), str(entry), 'yaarian-backend:t051-h3a'],
                     env=env, start_new_session=True, stdout=subprocess.PIPE,
                     stderr=subprocess.STDOUT, text=True)
output = ''
project = None
for line in p.stdout:
    output += line
    match = re.match(r'project (yaarian-set-try-[0-9a-f]{8}),', line)
    if match:
        project = match[1]
    if case == 'interrupt' and 'ok   stopping the server:' in line:
        time.sleep(.15)
        os.killpg(p.pid, signal.SIGINT)
rc = p.wait()
print(output)
if case == 'missing':
    assert rc==1 and 'missing: script' in output and not list((base/'data').glob('server-set-try-*'))
assert project
time.sleep(2)
label = 'label=com.docker.compose.project=' + project
pods = subprocess.check_output(['docker','ps','-aq','--filter',label])
nets = subprocess.check_output(['docker','network','ls','-q','--filter',label])
files = list((base/'data').glob('server-set-try-*/server.env'))
if pods or nets:
    settings = str(app/'infra/server/server.env.example')
    subprocess.run(['docker','compose','-p',project,'--env-file',settings,
                    '-f',str(app/'infra/server/docker-compose.yml'),
                    '-f',str(app/'infra/server/docker-compose.try.yml'),'down'],
                   env=dict(os.environ, YAARIAN_SERVER_ENV=settings,
                            YAARIAN_BACKEND_IMAGE='yaarian-backend:t051-h3a'), check=True)
assert not (pods or nets or files), (pods,nets,files)
assert rc == 1
assert ('stopped by SIGINT' if case == 'interrupt' else 'FAIL') in output

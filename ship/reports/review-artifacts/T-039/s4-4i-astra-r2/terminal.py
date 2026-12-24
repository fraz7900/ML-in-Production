import pty,os,time,signal,json,tempfile,select,subprocess
from pathlib import Path
os.chdir(Path(__file__).resolve().parent)
adb=Path('fake-adb.mjs').resolve()
adb.chmod(0o700)
def run(mode,hangup):
    d=Path(tempfile.mkdtemp(dir=Path.cwd()))
    note=d/'note.json'
    args=['node','../../projects/yaarian/node_modules/tsx/dist/cli.mjs','phone-call-test-child.ts']
    env=dict(PATH=os.environ['PATH'],TMPDIR='.',TSX_DISABLE_CACHE='1',FAKE_LOCK='astra1761-'+d.name,FAKE_STATE=str(d),FAKE_NOTE=str(note),FAKE_ADB=str(adb),PHONE_TEST_LOCK_FILE=str(d/'lock'),PHONE_TEST_OWNER_FILE=str(d/'owner'))
    def launch(m):
        pid,master=pty.fork()
        if pid==0: os.execvpe('node',args+[m],env)
        return pid,master
    def watch(until):
        buf=b''
        deadline=time.monotonic()+10
        while not until(buf):
            assert time.monotonic()<deadline,buf
            if select.select([master],[],[],0.02)[0]:
                try: part=os.read(master,4096)
                except OSError: part=b''
                if not part: raise Exception(buf)
                buf+=part
    pid,master=launch('run')
    watch(lambda b:b'Ready.' in b)
    if mode=='stop':
        os.killpg(pid,signal.SIGKILL)
        os.waitpid(pid,0)
        os.close(master)
        pid,master=launch('stop')
        watch(lambda b:(d/'sent').exists())
    if hangup: os.close(master)
    else: os.kill(pid,signal.SIGTERM)
    deadline=time.monotonic()+10
    while not (d/'sent').exists() and time.monotonic()<deadline: time.sleep(.02)
    assert (d/'sent').exists()
    probe=subprocess.run(args+['stop'],env=dict(env,FAKE_NOTE=str(d/'other.json')),capture_output=True,timeout=4)
    held=(probe.returncode==1 and b'pgrep' in probe.stdout and 'tcp:3000' in (d/'maps').read_text())
    while time.monotonic()<deadline:
        if os.waitpid(pid,os.WNOHANG)[0]: break
        time.sleep(.02)
    if not hangup: os.close(master)
    time.sleep(1.2)
    closed=json.loads(note.read_text()).get('stopped')
    left=[p for p in (d/'children').read_text().split()+[(d/'sent').read_text()] if Path('/proc',p,'stat').exists() and Path('/proc',p,'stat').read_text().split()[2]!='Z']
    print(mode,hangup,held,closed,left,flush=True)
    assert held and closed and not left and not (d/'maps').read_text()
for mode in ['run','stop']:
    for hangup in [True,False]: run(mode,hangup)

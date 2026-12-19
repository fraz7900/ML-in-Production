"""Run from projects/yaarian after locked install and build. Original replay.py mutations plus audio.py silence. Never persist raw streams."""
import os,sys,shutil,subprocess,socket,getpass,re,ipaddress,tempfile
from pathlib import Path
root=Path.cwd()
archive=Path(__file__).parent/'c2-astra'
base=root.parents[1]/'.review-scratch'
assert root.parts[-2:]==('projects','yaarian') and base.is_dir()
os.environ.update(TMPDIR=str(base/'t'),npm_config_logs_max='0',COMPOSE_PROFILES='media')
os.environ.pop('YAARIAN_E2E_BASE_URL',None)
work=Path(tempfile.mkdtemp(dir=base/'data'))
original=(archive/'replay.py').read_text()
exec(original[original.index('src="services/'):original.index('failed=[]')])
cases['silent']=(media,'await source.captureFrame(frame);','/* neither side supplies samples */')
cases['wrongTone']=(media,'sendAudio(sources[1]!, tones[1])','sendAudio(sources[1]!, tones[0])')
cases['compact']=(identity,cases['install'][1],cases['install'][2].replace('.install_id)', '.install_id.replaceAll("-", ""))'))
cases['cleanExit']=(media,'process.disconnect?.();','process.disconnect?.(); process.exit(0);')
cases['postblock']=(src+'safety/routes.ts','return calls.rows.map((call) => call.id);','''deliver([other], (account) => delivery.event([account], { type: "chat.message", message: {
        id: newOpaqueId("msg"), friendshipId: removed.rows[0]!.id, from: me,
        text: "After removal", sentAt: new Date().toISOString() } }));
      return calls.rows.map((call) => call.id);''')
def scan(output):
    ips=[x for x in re.findall(r'(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])|(?<![\w:])[a-fA-F0-9:]*::[a-fA-F0-9:]+|(?:[a-fA-F0-9]{1,4}:){7}[a-fA-F0-9]{1,4}',output)]
    net=False
    for ip in ips:
        try: net |= not ipaddress.ip_address(ip).is_loopback
        except ValueError: pass
    return dict(host=socket.gethostname().lower() in output.lower(),user=getpass.getuser().lower() in output.lower(),home=str(Path.home()) in output,network=net)
def run(label,cmd,dest):
    p=subprocess.run(cmd,cwd=dest,text=True,capture_output=True)
    out=p.stdout+'\n'+p.stderr
    print(label,'exit',p.returncode,'PASS lines',len(re.findall('^PASS ',out,re.M)), 'stdout',scan(p.stdout),'stderr',scan(p.stderr),flush=True)
    for line in out.splitlines():
        if line.startswith(('AssertionError','Error:','TypeError','F-T-','success CREATE','failure CREATE','RTC ','ℹ pass','ℹ fail','PASS F-T','test:e2e failed')) or 'error TS' in line or (label=='baseline' and line.startswith('PASS ')) or 'Missing expected exception' in line:
            if not any(scan(line).values()) and len(line)<170: print(line,flush=True)
    if label=='baseline' and not any(scan(out).values()):
        path=Path(__file__).with_name(Path(__file__).stem.replace('-replay','-baseline')+'.log')
        path.write_text(out)
        run('original-hostname',['python3',str(archive/'hostname.py'),str(path)],dest)
    return p.returncode
failed=[]
for label in sys.argv[1:]:
    old=label.startswith('old-')
    case=label.removeprefix('old-')
    d=work/label
    d.mkdir()
    for sub in ('scripts','services/backend','packages/shared'):
        shutil.copytree(root/sub,d/sub,ignore=shutil.ignore_patterns('node_modules'))
    for sub in ('package.json','tsconfig.base.json'): shutil.copy(root/sub,d)
    (d/'node_modules').symlink_to(root/'node_modules',target_is_directory=True)
    if old:
        for f in (d/'scripts').glob('*.ts'):
            f.write_bytes(subprocess.check_output(['git','show','892562d:projects/yaarian/scripts/'+f.name]))
    cmd=['node','--import','tsx','scripts/e2e-consent-call.ts'] if old else ['npm','run','test:e2e']
    if case=='smoke':
        shutil.copy(root/'scripts/e2e-smoke.ts',d/'scripts')
        cmd=['node','--import','tsx','scripts/e2e-smoke.ts']
    elif case=='hostname':cmd=['python3','scripts/e2e-hostname.py']
    elif case=='lifecycle':
        shutil.copy(archive/'lifecycle.mjs',d)
        cmd=['node','--import','tsx','lifecycle.mjs']
    elif case=='baseline':d=root
    else:
        file,needle,replacement=cases[case]
        if case in ('dan','carol') and not old: replacement=replacement.replace('][3]','][3]!').replace('][2]','][2]!')
        f=d/file
        raw=f.read_text()
        assert raw.count(needle)==1
        f.write_text(raw.replace(needle,replacement,1))
    actual=run(label,cmd,d)
    if (actual==0)!=(case in ('baseline','lifecycle') or old and case in cases): failed.append(label)
assert not failed,failed

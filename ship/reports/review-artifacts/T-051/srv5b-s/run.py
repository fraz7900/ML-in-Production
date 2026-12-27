import os, subprocess as sp, re, sys, time
from pathlib import Path
d=Path(__file__).resolve().parent
os.chdir(d.parents[1]/'projects/yaarian')
os.environ.update(NO_COLOR='1',YAARIAN_TEST_DATABASE='yaarian_srv5bs_test',YAARIAN_DB_TESTS='1',DEPLOY_ENV='test')
for k in ['DATABASE_URL','REDIS_URL','FORCE_COLOR']:os.environ.pop(k,None)
def run(label,cmd,mode='',limit=100):
    start=os.getloadavg()
    t=time.monotonic()
    try:
        p=sp.run(cmd,env=dict(os.environ,PROBE=mode),stdout=sp.PIPE,stderr=sp.STDOUT,timeout=limit)
        rc,out=p.returncode,p.stdout
    except sp.TimeoutExpired as e:rc,out=124,e.output or b''
    out=re.sub(r'\x1b\[[0-9;]*m','',out.decode(errors='replace'))
    info=f'{label} rc={rc} load(1,5,15)={start} -> {os.getloadavg()} seconds={time.monotonic()-t:.3f}'
    (d/(label+'.log')).write_text(info+'\n'+str(cmd)+'\n'+out)
    print(info,*[x.strip() for x in out.splitlines() if re.search(r'RATIO|WALL|LOADED|Tests  ',x)],flush=True)
    return rc
def test(label,mode='',args=[],prefix=[]):
    return run(label,prefix+['node_modules/.bin/vitest','run','--root','services/backend','--no-cache','--no-fsModuleCache','--maxWorkers=1','--reporter=verbose']+(['--config',str(d/'vitest.config.mjs')] if mode else [])+args,mode)
staff=['src/staff/clean-text.test.ts']
j5=['src/j5a-together.test.ts']
timed=staff+['-t','takes .*worst kinds']
if 'timing' in sys.argv:
    for i in range(10):
        if test('plain'+str(i),'plain',timed) and i==0: sys.exit(1)
    core=str(max(os.sched_getaffinity(0)))
    pin=['taskset','-c',core]
    busy=[]
    try:
        for i in range(3):busy.append(sp.Popen(pin+['python3','-c','import time; end=time.monotonic()+180\nwhile time.monotonic()<end:pass']))
        for i in range(10):
            assert all(p.poll() is None for p in busy)
            test('busy'+str(i),'busy',timed,pin)
    finally:
        for p in busy:p.terminate();p.wait()
    for mode in ['window','shown','restored']:test(mode,mode,timed)
if 'compare' in sys.argv:
    for mode in ['old','oldshown','shown','restored']:
        test('compare-'+mode,mode,timed,['timeout','-k','2s','22s'])
if 'checks' in sys.argv:
    for c in ['typecheck','lint']:run(c,['npm','run',c])
if 'db' in sys.argv:
    admin=['node','--input-type=module','-e',r"""import {Client} from 'pg';import {readFileSync} from 'node:fs';
    const url=new URL(readFileSync('services/backend/src/config.ts','utf8').match(/postgresql:\/\/[^"]+/)[0]);
    if(url.hostname!=='127.0.0.1')throw Error('local only');
    url.pathname='/postgres';
    const c=new Client({connectionString:url.href,connectionTimeoutMillis:3000});
    await c.connect();
    try {await c.query(process.argv[1]);console.log(process.argv[1])}finally{await c.end()}"""]
    if run('create',admin+['CREATE DATABASE yaarian_srv5bs_test']):sys.exit(1)
    try:
        test('both','',j5+staff)
        for mode in ['reject','stall','string','control']:test(mode,mode,j5+['-t','601:|602:|610:'])
    finally:
        if run('drop',admin+['DROP DATABASE yaarian_srv5bs_test']):sys.exit(2)

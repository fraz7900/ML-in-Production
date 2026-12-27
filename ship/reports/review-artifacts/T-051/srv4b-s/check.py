from pathlib import Path
from subprocess import Popen,run,STDOUT
import os,sys

here=Path(__file__).resolve().parent
assert os.environ['YAARIAN_TEST_DATABASE']=='yaarian_srv4bs_test'
src=Path('services/backend/src')
vitest=['node_modules/.bin/vitest','run','--root','services/backend','--maxWorkers=1','--no-fsModuleCache','--reporter=verbose']
def check(name,files,pattern,edit=None,load=False):
    busy=[]
    log=here/(name+'.log')
    cmd=vitest+['src/'+f+'.test.ts' for f in files.split()]+['-t',pattern]
    if edit:
        file,old,new=edit
        path=src/(file+'.ts')
        original=path.read_text()
        assert original.count(old)==1, (name,old)
        marker='S_PROBE_'+name
        changed=original.replace(old,new.replace('MARK',marker))
        if name=='sync':
            changed+="""
it("602: observe resources after construction throws", async () => {
  const suite=globalThis.probeSuite;
  const fake=vi.isFakeTimers();
  const spy=vi.isMockFunction(Redis.prototype.ping);
  vi.useRealTimers();
  vi.restoreAllMocks();
  try {
    const alive=(await suite.pool.query("SELECT count(*) AS n FROM accounts")).rows.length===1;
    console.error("S_OBSERVER", {fake,spy,alive});
    expect({fake,spy,alive}).toEqual({fake:false,spy:false,alive:false});
  } finally { await suite.close(); }
});
"""
    try:
        if edit: path.write_text(changed)
        if load:
            for core in ['2','3']:
                busy.append(Popen(['taskset','-c',core,'python3','-c','import time\nend=time.monotonic()+55\nwhile time.monotonic()<end: pass']))
            cmd=['taskset','-c','2,3']+cmd
        with log.open('w') as out:
            result=run(cmd,stdout=out,stderr=STDOUT)
    finally:
        if edit: path.write_text(original)
        for p in busy:
            if p.poll() is None: p.terminate()
            p.wait()
    print(name,result.returncode,'loaded' if edit and marker in log.read_text() else '-',flush=True)
    if edit: assert marker in log.read_text() and path.read_text()==original

j='j5a-together'
i='index-shutdown'
a='app'
t=i+'.test'
if 'load' in sys.argv:
    check('busy',j+' '+i+' '+a,'(591|601|602|610|571|612):',load=True)
    check('slow',i,'571:',(t,'await writeFile(preloadPath, preload);','await writeFile(preloadPath, preload + "\\nawait new Promise(r=>setTimeout(r,8000));"); console.error("MARK");'),True)
if 'faults' in sys.argv:
    check('late',j+' '+a,'(591|602):',(a,'if (closing) return;\n      timer =','console.error("MARK", closing);\n      timer ='))
    check('report',j,'601:',(a,'if (job.status === "rejected") throw job.reason;', 'if (job.status === "rejected") console.error("MARK");'))
    check('ring',j,'610:',(a,'clearInterval(ringTimer);','console.error("MARK");'))
    check('abort',i,'571:',(t,'controller.abort();','console.error("MARK");'))
    check('wait',i,'612:',(t,'canWaitForChild = false;','console.error("MARK");'))
    check('case','lock-sites','590:',('lock-sites',r'/\bINSERT\b/i.test(remaining)',r'(console.error("MARK"), /\bINSERT\b/.test(remaining))'))
    check('early',j,'(602|610|J5a starts)',(a,'await redis.ping().catch','if (options.pool) throw new Error("MARK");\n      await redis.ping().catch'))
    check('suffix','staff/k3l-fresh staff/k3k-repro','(714|740):',('staff/test-read-fixtures','id.slice(-6).replace','(console.error("MARK"), "0249_-").replace'))

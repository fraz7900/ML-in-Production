"""Run from the a46b520c review tree. Only scratch copies under data/ are instrumented."""
import json, os, pathlib, shutil, subprocess, tempfile, sys
P = pathlib.Path
root = P(__file__).resolve().parents[1]
app = root / 'projects/yaarian'
backend = app / 'services/backend'
tmp = P(tempfile.mkdtemp(dir=root/'data', prefix='t047-astra-'))
print(tmp, flush=True)
work = tmp/'services/backend'
shutil.copytree(backend, work, ignore=shutil.ignore_patterns('node_modules', 'dist'))
shutil.copy(app/'tsconfig.base.json', tmp)
(tmp/'node_modules').symlink_to(app/'node_modules', target_is_directory=True)
os.environ.update(CI='1', NO_COLOR='1', TMPDIR=str(tmp))
vitest = str(app/'node_modules/.bin/vitest')
def run(name, file, pattern=None):
    if '--config-only' in sys.argv: return
    args = [vitest, 'run', '--maxWorkers=1', '--no-color', 'src/'+file+'.test.ts']
    if pattern: args += ['-t',pattern]
    for n in range(2):
        p = subprocess.run(args, cwd=work, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=60)
        (tmp/f'{name}-{n}.log').write_text(p.stdout)
        print(name,n,p.returncode,*[l.strip() for l in p.stdout.splitlines() if any(x in l for x in ('ASTRA','AssertionError','Error:', 'Tests  ','Duration ', '❯ src/'))][:12],flush=True)
        if not p.returncode: break
test = 'src/accept-marker.test.ts'
base = subprocess.check_output(['git','show','8b8ba26e:projects/yaarian/services/backend/'+test],cwd=root,text=True)
head = (backend/test).read_text()
def probe(source):
    # Run just the immediately preceding test and the byte comparison. Delay the
    # completion of the former's final eligibility SELECT, never the mock sender.
    source = source.replace('db = await isolatedDatabase();','''db = await isolatedDatabase();
    const query = db.pool.query.bind(db.pool);
    db.pool.query = async (...args) => {
      const result = await query(...args);
      if (typeof args[0] === "string" && args[0].includes('AS "checkedAt", a.handle AS "callerHandle"') && !oldId) {
        oldId = result.rows[0].id;
        expect(result.rows[0].state).toBe("ringing");
        started = performance.now();
        await gate;
        console.log("ASTRA eligibility held ms", performance.now()-started);
      }
      return result;
    };''')
    source = source.replace('  let media: Media;', '''  let media: Media;
  let oldId, release, started;
  const gate = new Promise(resolve => { release = resolve; });''')
    source = source.replace('const ringingDenial = await mint(s2, callId);','''await expect.poll(() => oldId).toBe(callId);
      const ringingDenial = await mint(s2, callId);''')
    source = source.replace('const scenario = await ringing();','''release();
      const scenario = await ringing();''')
    source = source.replace('const caught = {','''console.log("ASTRA snapshot", answeringSecond, voip.map(p => p.payload.callId === oldId ? "old" : p.payload.callId === scenario.callId ? "own" : "other"));
      const caught = {''')
    return source
pattern='answers the loser like any other refusal|shows the caller identical'
for name, source in [('head',head),('base',base)]:
    (work/f'src/{name}.test.ts').write_text(probe(source))
    run(name,name,pattern)
run('whole','accept-marker')
run('spawn','app','DEPLOY_ENV is missing')
run('migration','consent-ordering-migration')
run('pool','pool-isolation')
report = json.loads(P('/home/fraz79/projects/paseo-trial-repo/data/t047-run5.json').read_text())
results = report['testResults']
print('run5', len(results), report['numPassedTests'], report['numPendingTests'], report['numFailedTests'], (max(r['endTime'] for r in results)-report['startTime'])/1000)
print('missing files', set(str(f.relative_to(backend)) for f in (backend/'src').rglob('*.test.ts'))-{r['name'].split('/backend/')[-1] for r in results})
print('skips',[(r['name'].split('/')[-1],sum(a['status']!='passed' for a in r['assertionResults'])) for r in results if any(a['status']!='passed' for a in r['assertionResults'])])
subprocess.run(['node','--input-type=module','-e',"""import { resolveConfig } from 'vitest/node';
for (const ci of [true,false]) {
 if (!ci) delete process.env.CI;
 const {test:c}=await resolveConfig({watch:false});
 console.log('config',ci,c.maxWorkers,c.testTimeout,c.hookTimeout,c.isolate,c.retry);
}"""],cwd=work,check=True)
config = json.loads((work/'tsconfig.json').read_text())
config['include'].append('vitest.config.ts')
(work/'testconfig.json').write_text(json.dumps(config))
p=subprocess.run([str(app/'node_modules/.bin/tsc'),'--noEmit','-p','testconfig.json'],cwd=work,text=True,capture_output=True,timeout=60)
print('include config',p.returncode,p.stdout[:350])

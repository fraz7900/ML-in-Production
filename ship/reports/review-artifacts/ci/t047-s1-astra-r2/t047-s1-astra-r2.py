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
    for n in range(1):
        p = subprocess.run(args, cwd=work, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=60)
        (tmp/f'{name}-{n}.log').write_text(p.stdout)
        print(name,n,p.returncode,*[l.strip()[:160] for l in p.stdout.splitlines() if any(x in l for x in ('ASTRA','AssertionError','Error:', 'Tests  ','Duration ', '❯ src/'))][:12],flush=True)
        if 'timed out' in p.stdout.lower() and 'AssertionError' not in p.stdout and not name.endswith('-solo'): run(name+'-solo',file,pattern)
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
prev = subprocess.check_output(['git','show','a46b520c:projects/yaarian/services/backend/'+test],cwd=root,text=True)
single='shows the caller identical'
def check(name, source, select=single):
    (work/f'src/{name}.test.ts').write_text(source)
    run(name,name,select)
for name, source in [('head',head),('base',base),('prev',prev)]:
    check(name,probe(source),pattern)
def slow(source, watch):
    source=source.replace('db = await isolatedDatabase();','''db = await isolatedDatabase();
    const query = db.pool.query.bind(db.pool);
    db.pool.query = async (...args) => {
      const result = await query(...args);
      if (typeof args[0] === "string" && args[0].includes('AS "checkedAt", a.handle AS "callerHandle"')) {
        await new Promise(resolve => setTimeout(resolve,1400));
      }
      return result;
    };''')
    source=source.replace('const scenario = await ringing();','const scenario = await ringing(); const t0 = performance.now();')
    source=source.replace('const events = await watch(scenario.caller);',f'''console.log("ASTRA poll elapsed", performance.now()-t0);
      await new Promise(resolve => setTimeout(resolve,{watch}));
      const events = await watch(scenario.caller);''')
    source=source.replace('const winnerReply = await accept(winner, scenario.callId);','''const winnerReply = await accept(winner, scenario.callId);
      console.log("ASTRA elapsed at accept",performance.now()-t0,winnerReply.status,winnerReply.body.state);
      expect(winnerReply.status).toBe(200);''')
    return source
check('slow',slow(head,0))
check('combined',slow(head,650))
check('combinedBase',slow(base,650))
for name, source in [('warnHead',head),('warnBase',base)]:
    warn=probe(source).replace('release();','').replace('logLines.length = 0;', '''logLines.length = 0;
      if (!answeringSecond) {
        await new Promise(resolve=>setTimeout(resolve,1450));
        release();
        console.log("ASTRA late warning",logLines.some(l=>l.includes("delivery_dropped")));
      }''')
    check(name,warn,pattern)
for mode in ['duplicate','otherAccount','noId','oldId']:
    inject='''if (answeringSecond) {
        const prior=voip.find(p=>p.payload.callId===scenario.callId);
        const extra={account:prior.account,payload:{...prior.payload}};
        MODE
        voip.push(extra);
      }'''
    action=dict(duplicate='',otherAccount='extra.account=scenario.caller.accountId;',noId='extra.payload={kind:"another.kind"};',oldId='extra.account=scenario.caller.accountId; extra.payload.callId=[...earlier][0];')[mode]
    check(mode,head.replace('const caught = {',inject.replace('MODE',action)+'\n      const caught = {'))
run('whole','accept-marker')

from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import os,json,subprocess
D=Path(__file__).resolve().parent
os.chdir(D.parents[1]/'projects/yaarian/services/backend')
assert subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()=='d823bc461cee213e72800f14a87585418f0f58af'
config=D/'copy.config.mjs'
config.write_text("""import {readFileSync} from 'node:fs'
export default {plugins:[{name:'review-copy',enforce:'pre',load(id){
 if(id===process.env.ASTRA_SRC) return readFileSync(process.env.ASTRA_COPY,'utf8')
}}]}
""")
S='auth/session-routes'
F='auth/F-T-033-81'
R='auth/routes'
def src(n): return Path('src/'+n+'.ts').resolve()
jobs=[]
def add(name,suite,pattern=None,source=None,copy=None,red=False):
    args=['../../node_modules/.bin/vitest','run','--no-fsModuleCache','src/'+suite+'.test.ts','--reporter=json','--outputFile='+str(D/(name+'.json'))]
    env={'YAARIAN_DB_TESTS':'1'}
    if pattern: args+=['-t',pattern]
    if source:
        path=D/(name+'.ts')
        assert copy!=src(source).read_text()
        path.write_text(copy)
        env.update(ASTRA_SRC=str(src(source)),ASTRA_COPY=str(path))
        args+=['--config',str(config)]
    jobs.append((name,args,env,red))
for suite in ['auth/pr185-opus',S,F,'read-limits','lock-sites']:
    add(suite.split('/')[-1],suite)
route=src(R).read_text()
guard='    if (request.body !== undefined) throw new HttpError(400, "invalid_request");\n'
assert route.count(guard)==2
add('without-guards',F,'astra body-',R,route.replace(guard,''),True)
add('late-guard',F,'refuses a body before|does not spend',R,route.replace(guard,'').replace('    const session = await requestSession(pool, request);\n    await rate.check("sessionRenew", session.accountId);\n','    const session = await requestSession(pool, request);\n    await rate.check("sessionRenew", session.accountId);\n'+guard).replace('    await pool.query("DELETE FROM sessions',guard+'    await pool.query("DELETE FROM sessions'),True)
add('no-extension',S,'1b[.] keeps',R,route.replace('clock_timestamp() + make_interval(secs => $2)','expires_at + make_interval(secs => $2 * 0::double precision)'),True)
t=src(S+'.test').read_text()
def extra(name,body):
    add(name,S,'R2 '+name,S+'.test',t.replace('  it("1. renews','  it("R2 '+name+'", async () => {\n'+body+'\n  });\n  it("1. renews'))
extra('bodyless-http','''    const u=await registerUser("wire");
    const headers={authorization:"Bearer "+u.sessionToken};
    const url="http://127.0.0.1:"+port+"/v1/session";
    const renew=await fetch(url+"/renew",{method:"POST",headers});
    expect(renew.status).toBe(200);
    RenewSessionResponse.parse(await renew.json());
    const out=await fetch(url,{method:"DELETE",headers});
    expect(out.status).toBe(204);
    expect(await out.text()).toBe("");
    expect((await fetch(url,{method:"DELETE",headers})).status).toBe(401);''')
extra('exact-ttl','''    const u=await registerUser("long");
    const tok=await insertSession(u.accountId,"31 days");
    const before=await dbClock();
    const r=await send("POST","/v1/session/renew",tok);
    const after=await dbClock();
    expect(r.statusCode).toBe(200);
    const saved=(await sessionExpiry(sha256(tok)))!;
    expect(saved.toISOString()).toBe(r.json().expiresAt);
    expect(saved.getTime()-30*DAY_MS).toBeGreaterThanOrEqual(before.getTime());
    expect(saved.getTime()-30*DAY_MS).toBeLessThanOrEqual(after.getTime());''')
start=t.index('  it("7. never')
end=t.index('  it("8.',start)
seven=t[start:end]
pos=seven.index('    expect(replies.map')
for kind in ['token','tokenHash']:
    for label,inject in [('header','replies[1]!.headers["x-review"]=marker;'),('frame','ws.messages[0]=marker;'),('body','replies[2]!.body=marker;'),('log','logs.push(marker);'),('protocol','Object.defineProperty(ws.socket,"protocol",{value:marker});')]:
        # Static markers only. Preserve every original assertion and replace its comparison fixture after all requests.
        case=seven[:pos].replace('const '+kind+' =','let '+kind+' =')+'    const marker="R2_FAKE_'+kind+'"; '+kind+'=marker; '+inject+'\n'+seven[pos:]
        add(label+'-'+kind,S,'7[.] never',S+'.test',t[:start]+case+t[end:],True)
lock=src('lock-sites.test').read_text()
pos=lock.index('    const lines',lock.index('reports the S0 rules against the backend sources'))
lock='import {writeFileSync as recordScan} from "node:fs";\n'+lock[:pos]+'    recordScan('+json.dumps(str(D/'scan-count.json'))+',JSON.stringify({violations:violations.length}));\n    expect(violations).toHaveLength(0);\n'+lock[pos:]
add('scan','lock-sites','reports the S0 rules against the backend sources','lock-sites.test',lock)
def run(job):
    name,args,env,red=job
    p=subprocess.run(args,env={**os.environ,**env},capture_output=True,text=True)
    dest=D/(name+'.json')
    if not dest.exists():
        print(name,p.stderr[-400:],flush=True)
        return dict(name=name,ok=False)
    j=json.loads(dest.read_text())
    a=[x for s in j['testResults'] for x in s['assertionResults'] if x['status'] in ['passed','failed']]
    errors=[msg.splitlines()[0][:125] for x in a for msg in x['failureMessages']]
    ok=bool(a) and ((p.returncode==1 and len(errors)==len(a) and all('AssertionError' in e for e in errors)) if red else (p.returncode==0 and j['numPassedTests']==len(a)))
    print(name,p.returncode,j['numPassedTests'],j['numFailedTests'],errors[:3],ok,flush=True)
    return dict(name=name,command=args,code=p.returncode,passed=j['numPassedTests'],failed=j['numFailedTests'],expectedFailure=red,ok=ok)
with ThreadPoolExecutor(max_workers=3) as pool:
    results=list(pool.map(run,jobs))
(D/'results.json').write_text(json.dumps(results,indent=2))
assert all(r['ok'] for r in results)

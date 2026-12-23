# From repo root after npm ci and build:shared. Uses only the PR's doubles and compose config.
import pathlib,subprocess,os,tempfile,shutil
P=pathlib.Path
y=P('projects/yaarian').resolve()
d=P(tempfile.mkdtemp(dir='data',prefix='r202-')).resolve()
print(d,flush=True)
(d/'node_modules').symlink_to(y/'node_modules',target_is_directory=True)
for name in ['package.json','apps/mobile/package.json','apps/mobile/tsconfig.json','infra/docker-compose.yml','infra/docker-compose.phone-test.yml','scripts/e2e-media.ts','scripts/e2e-media-tcp.test.ts','scripts/phone-test-livekit.sh','apps/mobile/__tests__/phoneTestLiveKit.test.ts']:
 p=d/name
 p.parent.mkdir(parents=True,exist_ok=True)
 shutil.copyfile(y/name,p)
s=d/'scripts/phone-test-livekit.sh'
t=d/'apps/mobile/__tests__/phoneTestLiveKit.test.ts'
m=d/'scripts/e2e-media.ts'
mt=d/'scripts/e2e-media-tcp.test.ts'
S,T,M,MT=[a.read_text() for a in (s,t,m,mt)]
failures=[]
def run(label,cmd,cwd):
 r=subprocess.run(cmd,cwd=cwd,env=dict(os.environ),stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=50)
 (d/(label+'.log')).write_text(r.stdout)
 if label in ['probes','stats'] and r.returncode: failures.append(label)
 print(label,r.returncode,*[l for l in r.stdout.splitlines() if l.startswith(('Tests:', 'PROBE','ℹ fail','✖ '))][:6],flush=True)
def jest(label):
 run(label,[d/'node_modules/.bin/jest','--runInBand','phoneTestLiveKit.test.ts'],d/'apps/mobile')
def media(label):
 run(label,['node','--import','tsx','scripts/e2e-media-tcp.test.ts'],d)
# Direct tests against unmodified helper. Keep the double's files for inspection.
t.write_text(T[:T.index('describe("scripts/')].replace('rmSync(box.root, { recursive: true, force: true });','')+r"""
function report(label:string, res: ReturnType<typeof runScript>) {
 process.stdout.write("PROBE "+label+" "+JSON.stringify([res.status,readContainerRunning(FAKE_ID),res.output.trim()])+"\n");
 expect(res.status).not.toBe(0);
}
it("multiline",()=>{
 putContainer(FAKE_ID,{config: EXPECTED_CONFIG+"\nextra"});
 report("multiline",runScript(["check"]));
});
it("grep error",()=>{
 putContainer(FAKE_ID);
 writeFileSync(join(box.binDir,"grep"),"#!/bin/bash\nexit 2\n",{mode:0o755});
 report("grep",runScript(["stop"]));
});
it("service ending in newline",()=>{
 putContainer(FAKE_ID,{service:"$'livekit\\n'"});
 report("service",runScript(["stop"]));
});
it("late start competing with another caller",()=>{
 // Simulate the first caller having finished just after the second caller's bind probes.
 // First create a healthy fixture. Replay the initial no-result ps, then model a no-op up --no-recreate.
 putContainer(FAKE_ID);
 const stub=DOCKER_STUB.replace('  ps)', '  ps)\n    if [[ "$#" == 4 ]]; then exit 0; fi').replace('  compose)', '  compose) exit 0 ;;\n  unused)');
 writeFileSync(join(box.binDir,"docker"),stub);
 report("race",runScript(["start"]));
});
it("ps fails after printing an ID",()=>{
 putContainer(FAKE_ID);
 writeFileSync(join(box.binDir,"docker"),DOCKER_STUB.replace('  ps)', '  ps) echo "$FAKE_CID"; exit 2 ;;\n  unused)'));
 const res=runScript(["stop"]);
 expect(res.status).toBe(1); expect(readContainerRunning(FAKE_ID)).toBe(true);
});
it("partial logs still need the warning",()=>{
 putContainer(FAKE_ID);
 writeFileSync(join(box.binDir,"docker"),DOCKER_STUB.replace('  logs)', '  logs) echo partial; exit 1 ;;\n  unused)'));
 const res=runScript(["stop"]);
 expect(res.status).toBe(1);
 expect(readContainerRunning(FAKE_ID)).toBe(true);
 expect(res.output).toMatch(/do not share/i);
});
it("slow inspect fails with no stdout",()=>{
 putContainer(FAKE_ID);
 writeFileSync(join(box.binDir,"docker"),DOCKER_STUB.replace('  inspect)', '  inspect) sleep 0.25; exit 1 ;;\n  unused)'));
 const res=runScript(["stop"]);
 expect(res.status).toBe(1);
 expect(readContainerRunning(FAKE_ID)).toBe(true);
});
it("Node startup error",()=>{
 putContainer(FAKE_ID,{running:false});
 writeFileSync(join(box.binDir,"node"),'#!/bin/bash\nexec "' + process.execPath + '" --require ./missing-preload.cjs "$@"\n');
 report("node",runScript(["start"]));
});
""")
jest('probes')
mt.write_text(MT+r"""
test("unresolved selected pair",()=>assert.throws(()=>run(
 side([{...tcp,nominated:false}],{selected:"missing"}),
 side([{...grown,nominated:false}],{selected:"missing"}))));
test("transport totals include an unaccounted path during audio",()=>{
 const end=side([{...tcp,sent:tcp.sent+1n,received:tcp.received+1n}],{changes:3});
 const full=side([grown],{changes:3});
 for(let i=3;i<full.length;i++)end[i]=full[i]!;
 assert.throws(()=>run(side([tcp]),end));
});
test("replaced TCP pair, transport totals grow",()=>{
 const end=side([{...tcp,id:"next",sent:2500n,received:2500n}],{changes:2});
 const full=side([{...tcp,id:"next",sent:tcp.sent+2500n,received:tcp.received+2500n}],{changes:2});
 for(let i=3;i<full.length;i++)end[i]=full[i]!;
 run(side([tcp]),end);
});
""")
media('stats')
mt.write_text(MT)
t.write_text(T)
if os.environ.get('MUTATE'):
 jest('control')
 for label,a,b in [
  ('ignore-health','[[ "${state}" == "true healthy" ]]','true'),
  ('ignore-label','[[ "${service}" == "${SERVICE_NAME}" ]]','true'),
  ('config-prefix','== "${EXPECTED_CONFIG}"','== "${EXPECTED_CONFIG}"*'),
  ('ignore-inspect-error','|| fail "Could not inspect container ${2:0:12}."','|| true'),
  ('ignore-up-error','|| fail "docker compose up did not finish; a ${PROJECT_NAME} container may be starting or running. Wait for it to end, then run stop."','|| true'),
  ('ignore-port-error','|| fail "Could not read published ports of container ${cid:0:12}."','|| true')]:
  assert a in S
  s.write_text(S.replace(a,b))
  jest(label)
 s.write_text(S)
 for label,a,b in [
  ('no-tone-check','assert(results.every((result) => result.status === "fulfilled"), audioFailure);',''),
  ('no-local-protocol','assert.equal(localProtocol, "tcp",','assert.equal("tcp", "tcp",'),
  ('no-port','assert.equal(remote.port, expectedPort,','assert.equal(expectedPort, expectedPort,'),
  ('no-bytes','afterSent > beforeSent && afterReceived > beforeReceived','true')]:
  assert a in M
  m.write_text(M.replace(a,b))
  media(label)
if failures: raise SystemExit('Failed expectations: '+','.join(failures))

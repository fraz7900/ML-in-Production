// Extra cases using the unchanged fake, appended by probes.py in place of the stock tests.
async function checkStatus(setup: Setup, match: RegExp) {
  const {code,out,calls} = await world(setup).run("status");
  console.log(JSON.stringify({code,out,calls}));
  assert.equal(code,1,out);
  assert.match(out,match);
}
it("1300 Redis inspect fails when postgres is already unhealthy", async () => {
  await checkStatus({...B, more:{health:{postgres:"unhealthy"},fault:{n:6,how:"fail"}}}, /redis: not known/);
});
it("1301 running image name lookup fails", async () => {
  await checkStatus({...B,more:{fault:{n:9,how:"fail"}}}, /server: .*not known/);
});
it("1301 refusal explanation cannot look up the image", async () => {
  await checkStatus({...with48("n"),more:{fault:{n:19,how:"fail"}}}, /not known/);
});
it("1302 a chosen tag the settings do not select", async () => {
  const {out} = await world({...B,live:"a",more:{configured:"yaarian-backend:b"}}).run("status");
  console.log(out);
  assert.doesNotMatch(out,/would start the chosen one/);
});
it("1303 silent output for a successful Redis inspection", async () => {
  const at = world(B);
  const fake=join(at.dir,"docker");
  writeFileSync(fake, FAKE_DOCKER.replace('const c = s.containers.find', 'if (a[1] === "redis") process.exit(0); const c = s.containers.find'));
  const {code,out}=await at.run("status");
  console.log(code,out);
  assert.equal(code,1);
  assert.match(out,/redis: not known/);
});
it("1304 every second cut is reached", async () => {
  const setup={ has: "a b y yw", live: "a", started: "a", runs: "a" };
  const command="deploy y";
  const clean=await world(setup).run(command);
  const calls=clean.calls.length;
  const n=clean.calls.indexOf("up")+1;
  for(let i=n;i<=calls;i++){
    const at = world({...setup,more:{fault:{n:i,how:"cut"}}});
    assert.equal((await at.run(command)).code,null);
    const next=1+((i*7)%calls);
    at.set({ fault: { n: at.get().log.length + next, how: "cut" } });
    const second=await at.run(command);
    console.log({i,next,got:second.calls.length,result:second.code});
    assert.equal(second.code,null);
  }
});

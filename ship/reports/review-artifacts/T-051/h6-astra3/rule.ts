// Append to the unchanged fake through stateOf, world and the image fixtures.
// A damaged image's mark was removed (README 33). Only the database has 048.
// A manual up for y was cut after create. A second manual change selected a
// and was cut before up. No command has ever started y.
const createdY = container("y", {state:"created", health:"none",since:"0001-01-01T00:00:00Z"});
const orphan: Setup = {has:"a y",live:"a",started:"a",db:"y",more:{containers:[createdY]}};
it("1307 the independent judge must flag deploy of a back-only target",async()=>{
  const w=world(Y);
  const script=join(w.dir,"yaarian.sh");
  // Inject only at the deploy-specific check, without changing the fake.
  const original=readFileSync(script,"utf8");
  const changed=original.replace('[[ $2 == back ]] || ((', 'true || ((');
  assert.notEqual(changed,original);
  writeFileSync(script,changed);
  const result=await w.start("deploy a").done;
  assert.equal(result.code,0);
  assert.ok(w.get().log.includes("up"));
  console.log(result,w.now(),w.get().bad);
  assert.ok(w.get().bad.length>0,"judge did not reject deploy a on 048");
});
it("1305 back needs a witness at the instant of start",async()=>{
  const w=world(orphan);
  console.log((await w.run("status")).out);
  const result=await w.start("back a").done;
  console.log(result,w.now(),w.get().bad,w.get().log);
  console.log("status after:",(await w.start("status").done).out);
  assert.deepEqual(w.get().bad,[]);
});
it("1305 a cut after removal must leave enough evidence to retry back",async()=>{
  const baseline=world(orphan);
  await baseline.start("back a").done;
  const n=baseline.get().log.indexOf("rm")+1;
  assert.ok(n>0);
  const w=world(orphan);
  w.set({fault:{n,how:"cut"}});
  assert.equal((await w.run("back a")).code,null);
  w.set({fault:undefined});
  const next=await w.run("back a");
  console.log(next.out);
  assert.equal(next.code,0,next.out);
});
it("1306 status and the operator need the final list after a stop",async()=>{
  // After a cut newer image e has applied 048 and is finishing 049.
  const w=world({has:"a e",live:"e",started:"a e",db:"n",images:{e:{broken:false,fails:undefined,
    migrations:{...BASE,...NO,"049_fails.sql":"-- back: no: do the second step"}}},
    more:{containers:[container("e",{health:"starting"})]}});
  const refusal=await w.run("back a");
  assert.equal(refusal.code,1);
  assert.ok(!refusal.calls.includes("stop"));
  console.log("before stop",refusal.out);
  // A migration finishes before the operator's README 'server stop backend'.
  w.set({db:Object.keys(IMAGES.e!.migrations),containers:[container("e",{state:"exited",health:"none"})]});
  const after=await w.run("back a");
  console.log("after stop",after.out);
  assert.match(after.out,/049_fails.sql/);
  // The README uses only the original list. 049 also requires its own steps.
  assert.match(refusal.out,/049_fails.sql/);
});

// Extra cases appended to the harness by probes.py.
it("failed inspection distinguishes target and history for deploy, back and status", async () => {
  const setup = {has:"a b", started:"b"};
  const state=stateOf(setup);
  state.tags["yaarian-backend:again"]=id("a");
  for (const cmd of ["deploy again","back again","status"]) {
    for (const skip of [0,1]) {
      const at=world(setup,state);
      at.set({fault:{step:"image-inspect",skip,how:"fail"}});
      const r=await at.run(cmd);
      console.log(cmd, skip, r.code, r.out);
      assert.equal(r.code,1);
      const line=cmd==="status"?r.out.split("\n").find(s=>s.startsWith("again:"))!:r.out;
      if(skip===0) assert.match(line,/image_not_read: a, tag again/);
      else {
        assert.match(line,/image_not_read: b/);
        assert.doesNotMatch(line,/tag again/);
      }
    }
  }
});
it("inspection failure of serving image can hide missing replacement commit",async()=>{
  const setup={has:"a u",started:"u",runs:"u",live:"u"};
  const state=stateOf(setup);
  state.images[id("a")].commit="";
  const at=world(setup,state);
  const refusal=await at.run("deploy a");
  assert.match(refusal.out,/image_without_commit/);
  // Reproduce the same inspection failing for u in deploy and status.
  const n=refusal.calls.lastIndexOf("image-inspect")+1;
  at.set({fault:{n:n+at.get().log.length,how:"fail"}});
  const broken=await at.run("deploy a");
  console.log(broken.out);
  assert.match(broken.out,/image_not_read: u/);
  const first=(await world(setup,state).run("status")).calls.indexOf("image-inspect")+1;
  at.set({fault:{n:first+at.get().log.length,how:"fail"}});
  const r=await at.run("status");
  console.log(r.out);
  assert.match(r.out,/a: not known: image_not_read: u/);
  assert.doesNotMatch(r.out,/image_without_commit/);
  at.set({fault:undefined});
  removeByHand(at,"u");
  const retry=await at.run("deploy a");
  console.log(retry.out);
  assert.match(retry.out,/image_without_commit/);
  assert.equal(at.get().containers.length,0);
});
it("status with no revision, then with precondition failure",async()=>{
  const setup={has:"a u",started:"u"};
  const state=stateOf(setup);
  state.images[id("u")].commit="";
  const at=world(setup,state);
  assert.match((await at.run("deploy a")).out,/image_not_read: u/);
  removeByHand(at,"u");
  assert.equal((await at.run("deploy a")).code,0);
  const r=await at.run("status");
  console.log(r.code,r.out);
  assert.equal(r.code,0);
  assert.match(r.out,/u: refused: image_without_commit/);
  at.set({health:{redis:"unhealthy"}});
  const next=await at.run("status");
  console.log(next.code,next.out);
  assert.doesNotMatch(next.out,/^u:/m);
});
it("interruption with each combination of references",async()=>{
  for(const mask of [7,6,5,4,3,2,1,0]){
    const at=world({has:"a u",started:mask&1?"u":"",live:mask&2?"u":undefined,
      more:{containers:mask&4?[container("u",{state:"exited"})]:[]}});
    const r=await at.run("deploy a");
    console.log(mask,r.out.trim());
    assert.equal(r.code,mask?1:0);
    if(mask)assert.match(r.out,/image_not_read: u/);
  }
});
it("judge with clean lock and no previous faults",()=>{
  for (const [target,history] of [["a",""],["u",""],["h",""],["a","u"],["a","h"],["a","nocommit"]]){
    const setup={has:"a h u",started:history==="nocommit"?"":history};
    const s=stateOf(setup);
    if(history==="nocommit") s.images[id("a")].commit="";
    const at=world(setup,s);
    at.set({locked:true,command:"deploy",from:0});
    const d=join(at.dir,"docker");
    execFileSync(d,["tag",id(target),"yaarian-server:live"]);
    execFileSync(d,["compose","-","-","-","-","-","-","up","--no-deps","backend"]);
    console.log({target,history,bad:at.get().bad});
    assert.deepEqual(at.get().bad,history==="nocommit"||(!history&&target==="a")?[]:["forbidden "+id(target)]);
  }
});

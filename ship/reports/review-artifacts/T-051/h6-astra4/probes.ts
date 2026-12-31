import { spawnSync } from "node:child_process";
it("1300, 1301, 1302", async()=>{
  const down=await world({...B,more:{health:{postgres:"unhealthy"},fault:{n:6,how:"fail"}}}).run("status");
  console.log(down.code,down.out);
  assert.match(down.out,/redis: not known/);
  assert.equal(down.code,1);
  for (const command of ["status","back a"]){
    const setup=with48("n");
    const baseline=await world(setup).run(command);
    const lookups=baseline.calls.flatMap((name,i)=>name==="image-inspect"?[i+1]:[]);
    assert.equal(lookups.length,2);
    for(const n of lookups){
      const result=await world({...setup,more:{fault:{n,how:"fail"}}}).run(command);
      console.log(command,n,result.code,result.out);
      assert.equal(result.code,1);
      assert.doesNotMatch(result.out,/commit \)|migration_no_back/);
      assert.match(result.out,/not known|image_not_read/);
    }
  }
  const other=await world({...B,live:"a",more:{configured:"yaarian-backend:b"}}).run("status");
  console.log(other.code,other.out);
  assert.doesNotMatch(other.out,/would start/);
});
it("1305 no removal when a created container is the only yes",async()=>{
  const at=world({has:"a y",db:"y",live:"a",started:"a",more:{containers:[
    container("y",{since:"0001-01-01T00:00:00Z",state:"created",health:"none"})]}});
  for(const cmd of ["status","back a","back a"]){
    const r=await at.run(cmd);
    console.log(r.code,r.out);
    assert.match(r.out,/migration_unknown/);
    assert.ok(!r.calls.some(c=>["stop","up","rm"].includes(c)));
  }
});
it("1306 a second refusal under the lock",async()=>{
  const at=world({...with48("e"),more:{held:"049_fails.sql",db:Object.keys(IMAGES.n!.migrations)}});
  const first=await at.run("back a");
  console.log(first.out);
  assert.doesNotMatch(first.out,/049/);
  assert.ok(!at.get().locked);
  at.set({containers:[container("e",{state:"exited"})]});
  const last=await at.run("back a");
  console.log(last.out);
  assert.ok(at.get().locked);
  assert.match(last.out,/048_new.sql.*049_fails.sql/);
});
// Time only the wait, from first ps after up to the next stop. No fallback.
it("1308 hanging final ps must not buy another full second of sleep",async()=>{
  const w=world({has:"a"});
  const fake=join(w.dir,"docker");
  const source=FAKE_DOCKER.replace("s.log.push(step);",`
    const afterUp=s.log.includes("up");
    s.log.push(step);
    if(afterUp && step==="ps" && !s.waitStart){
      s.waitStart=Date.now();
      s.fault={n:s.log.length,how:"hang"};
    }
    if(afterUp && step==="stop") s.waitEnd=Date.now();`);
  assert.notEqual(source,FAKE_DOCKER);
  writeFileSync(fake,source);
  const result=await w.run("deploy a");
  const s=w.get();
  console.log({result,elapsed:s.waitEnd-s.waitStart,limit:READY_SECONDS*1000});
  assert.equal(result.code,1);
  assert.ok(s.waitEnd-s.waitStart<READY_SECONDS*1000+700);
});

it("mark before live - test the independent judge on a forbidden request",async()=>{
  const setup={has:"a y m",live:"a",runs:"a",started:"a"};
  const at=world(setup);
  at.set({fault:{step:"tag",skip:2,how:"cut"}});
  assert.equal((await at.run("deploy y")).code,null);
  at.set({fault:undefined});
  console.log("cut",at.now(),at.get().ever,at.get().chosen);
  assert.equal(at.now(),"- a a,y");
  const control=await world(setup,at.get()).run("deploy m");
  console.log("control",control.out);
  assert.match(control.out,/migration_changed/);
  // Feed the same fake the proposed start of m. Leave y's started tag intact.
  const call=(...args:string[])=>{
    const r=spawnSync(join(at.dir,"docker"),args,{encoding:"utf8"});
    assert.equal(r.status,0,r.stderr);
  };
  const compose=["compose","-p","yaarian-server","--env-file",at.settings,"-f","test.yml"];
  call("rm",at.get().containers[0].id);
  call("tag",id("m"),"yaarian-server:started-m");
  call("tag",id("m"),"yaarian-server:live");
  at.set({from:at.get().log.length,command:"deploy"});
  call(...compose,"up","-d","--no-deps","--force-recreate","--pull","never","backend");
  console.log("after simulated up",at.now(),at.get().bad);
  assert.ok(at.get().bad.includes("forbidden sha256:m"),"judge missed the marked y");
});
it("alias of an unreadable target",async()=>{
  const at=world({...B,has:"a b u"});
  at.set({tags:{...at.get().tags,"yaarian-backend:again":id("u")}});
  const r=await at.run("deploy again");
  console.log(r.code,r.out);
  assert.match(r.out,/image_not_read: again /);
});
it("damaged live after removing its mark and stopping",async()=>{
  const at=world({has:"a u",live:"u",started:"a",more:{containers:[container("u",{state:"exited"})]}});
  for (const cmd of ["back a","deploy a"]){
    const r=await at.run(cmd);
    console.log(cmd,r.code,r.out);
    assert.match(r.out,/image_not_read: u/);
    assert.ok(!r.calls.includes("up"));
  }
});
it("failed recovery stop uses failed prefix",async()=>{
  const setup={...B,has:"a b d",images:{b:{left:{restarts:3}}}};
  const clean=await world(setup).run("deploy d");
  const n=clean.calls.lastIndexOf("stop")+2;
  assert.equal(clean.calls.filter(c=>c==="stop").length,3);
  const r=await world({...setup,more:{fault:{n,how:"fail"}}}).run("deploy d");
  console.log(r.code,r.out);
  assert.match(r.out,/failed_server_not_seen_stopped/);
});

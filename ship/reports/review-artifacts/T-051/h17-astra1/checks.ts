it("aliases, including the other image and inspect failure", async () => {
  const setup={has:"a u",started:"u"};
  const s=stateOf(setup);
  s.tags["yaarian-backend:again"]=id("u");
  s.tags["yaarian-backend:other"]=id("a");
  for (const command of ["deploy again","back again","deploy other","back other","status"]) {
    const r=await world(setup,s).run(command);
    console.log(command,r.code,r.out);
    assert.equal(r.code,1);
    if(command==="status"){
      assert.match(r.out,/^again: not known: image_not_read: again /m);
      assert.match(r.out,/^other: not known: image_not_read: u /m);
    } else assert.match(r.out,command.endsWith("again")?/image_not_read: again /:/image_not_read: u /);
  }
  const bad=world(setup,s);
  bad.set({fault:{step:"image-inspect",how:"fail"}});
  console.log("inspect failure",(await bad.run("deploy again")).out);
});
it("fallback names the former image without using the typed target",async()=>{
  const w=world({has:"a e",live:"a",runs:"a",started:"a"});
  w.set({tags:{...w.get().tags,"yaarian-backend:alias":id("e")}});
  const r=await w.run("deploy alias");
  console.log(r.out);
  assert.match(r.out,/no way back: migration_no_back: 048_new.sql of e /);
});
it("judge after both removals, plus an unreadable counting image",async()=>{
  for (const [wrong,other,attempt] of [["m","y","m"],["u","a","m"],["u","a","u"]]){
    const w=world({has:"a y m u",live:wrong,started:wrong+" "+other,runs:wrong});
    removeByHand(w,wrong);
    // Hold a separate y mark for the second case to check the retained history.
    const docker=join(w.dir,"docker");
    if(wrong==="u" && attempt==="m") execFileSync(docker,["tag",id("y"),"yaarian-server:started-y"]);
    w.set({locked:true,command:"deploy",from:0});
    const control=await world({has:"a y m u"},w.get()).run("deploy "+attempt);
    execFileSync(docker,["tag",id(attempt),"yaarian-server:live"]);
    execFileSync(docker,["compose","-","-","-","-","-","-","up","--no-deps","backend"]);
    console.log({wrong,attempt,control:control.out,bad:w.get().bad});
    if(attempt==="m") assert.ok(w.get().bad.includes("forbidden "+id(attempt)));
  }
});
it("step 3 with a different used container and a damaged mark",async()=>{
  const setup={has:"a n u y",started:"a u",live:"a",db:"n",more:{containers:[container("n",{state:"exited"})]}};
  const w=world(setup);
  const r=await w.run("deploy y");
  console.log("initial",r.out);
  assert.match(r.out,/image_not_read: u/);
  const tags={...w.get().tags};
  delete tags["yaarian-server:started-u"];
  const control=world(setup,w.get());
  control.set({tags});
  console.log("retain other container",(await control.run("deploy y")).out);
  removeByHand(w,"u");
  const result=await w.start("deploy y").done;
  console.log("remove backend as written",result,w.get().bad);
  assert.ok(w.get().bad.includes("forbidden sha256:y"));
});
it("status after removing damaged image with no revision",async()=>{
  const w=world({has:"a u",started:"a u",live:"u",runs:"u",images:{u:{commit:""} as Partial<Image>}});
  const images=w.get().images;
  images[id("u")].commit="";
  w.set({images});
  console.log("initial",(await w.run("deploy a")).out);
  removeByHand(w,"u");
  await w.run("deploy a");
  const result=await w.run("status");
  console.log(result.code,result.out);
});
it("mixed hidden by no and missing commit",async()=>{
  const w=world({has:"a n w",started:"n",db:"n"});
  const images=w.get().images;
  const revision=images[id("w")].commit;
  images[id("w")].commit="";
  w.set({images});
  assert.match((await w.run("back w")).out,/image_without_commit/);
  images[id("w")].commit=revision;
  w.set({images});
  const blocked=await w.run("back w");
  console.log(blocked.out);
  assert.match(blocked.out,/migration_no_back/);
  assert.doesNotMatch(blocked.out,/migration_mixed/);
  const allowed=world({has:"a y w",started:"y",db:"y"});
  assert.match((await allowed.run("back w")).out,/migration_mixed/);
});
it("step 3 interruption points and a mistyped replacement tag",async()=>{
  const w=world({has:"a y m",live:"m",started:"y m",db:"y",
    more:{containers:[container("m",{state:"exited"})]}});
  const blocked=async()=>{
    const r=await w.run("deploy y");
    assert.match(r.out,/migration_changed/);
    assert.ok(!r.calls.includes("up"));
  };
  await blocked();
  w.set({containers:[]});
  await blocked();
  const tags=w.get().tags;
  delete tags["yaarian-server:started-m"];
  w.set({tags});
  await blocked();
  removeByHand(w,"m");
  assert.match((await w.run("deploy absent")).out,/image_missing/);
  assert.match((await w.run("deploy a")).out,/migration_missing_in_image/);
  await blockedForM();
  async function blockedForM(){
    assert.match((await w.run("deploy m")).out,/migration_changed/);
  }
  assert.equal((await w.run("deploy y")).code,0);
});

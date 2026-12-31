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

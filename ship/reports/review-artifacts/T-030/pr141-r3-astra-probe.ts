  it("r3 release, send counts and legacy controls", async () => {
    const f = await friends(), target = build(1);
    const sends = new Map(), ends = new Map();
    target.addHook("onSend", async(req, _, payload) => {sends.set(req.id,(sends.get(req.id)??0)+1);return payload;});
    target.addHook("onResponse", async(req) => {ends.set(req.id,(ends.get(req.id)??0)+1);});
    try {
      await target.ready();
      const cases = [
        [3,"application/json","{"], [3,"application/json","x".repeat(1050000)], [3,"application/octet-stream","x"],
        [3,"application/json","{}"], [2,"application/json","{"], [1,"application/json","{"]
      ] as const;
      await Promise.all(cases.map(async ([v,type,payload])=>{
        const t=performance.now();
        const r=await target.inject({method:"PUT",url:path(f.id,v),headers:{"content-type":type},payload});
        const ms=Math.round(performance.now()-t);
        console.log("v",v,type,payload.length,r.statusCode,ms);
        expect(r.statusCode).toBeGreaterThanOrEqual(400);
        expect(ms).toBeLessThan(v===3?2250:500);
        if(v===3) expect(ms).toBeGreaterThanOrEqual(1950);
      }));
      await sleep(100);
      console.log("sends", [...sends.values()],"responses",[...ends.values()]);
      for(const m of [sends,ends]) expect([...m.values()]).toEqual(cases.map(()=>1));
    } finally {await target.close()}
  });
  it("r3 valid confirm with body completing at 2700ms", async()=>{
    const f=await friends();
    const {offer}=reply(await get(f,f.a));
    const {Readable}=await import("node:stream");
    const start=performance.now();
    const r=await app.inject({method:"POST",url:path(f.id)+"/confirm",headers:{
      authorization:"Bearer "+f.a.sessionToken,"content-type":"application/json"},
      payload:Readable.from((async function*(){yield Buffer.from("{"); await sleep(2700);
        yield Buffer.from(JSON.stringify({receipt:offer.receipt}).slice(1));})())});
    const ms=performance.now()-start;
    console.log("slow body",r.statusCode,ms);
    expect(r.statusCode).toBe(503);
    expect(ms).toBeLessThan(2250);
  });
  it("r3 paired viewer GET and OFF",async()=>{
    const a=await friends(), b=await friends();
    reply(await put(a,a.b,randomUUID()));
    for(const kind of ["GET","GET","OFF"]){
      const times=await Promise.all([a,b].map(async f=>{
        const start=performance.now();
        const result=reply(await (kind==="GET"?get(f,f.a):put(f,f.a,randomUUID(),{enabled:false})));
        expect(result.offer.mine).toBe(false);
        return Math.round(performance.now()-start);
      }));
      console.log(kind,"friend ON/OFF",times);
      expect(Math.abs(times[0]-times[1])).toBeLessThan(50);
    }
  });
  it("r3 loopback confirm while the final body chunk is pending",async()=>{
    const f=await friends();
    const {offer}=reply(await get(f,f.a));
    const {request}=await import("node:http");
    const {startServer}=await import("./app.js");
    const target=build(1);
    const events:string[]=[];
    let t=0;
    const mark=(name:string)=>events.push(name+" "+Math.round(performance.now()-t));
    target.addHook("onRequest",async()=>{mark("ingress")});
    target.addHook("preValidation",async()=>{mark("parsed")});
    target.addHook("onSend",async(_,__,p)=>{mark("send");return p});
    try{
      const port=await startServer(target,0);
      t=performance.now();
      const result=await new Promise<{status:number,ms:number}>((resolve,reject)=>{
        const req=request({host:"127.0.0.1",port,method:"POST",path:path(f.id)+"/confirm",
          headers:{authorization:"Bearer "+f.a.sessionToken,"content-type":"application/json"}},res=>{
          mark("headers"); res.resume();
          resolve({status:res.statusCode!,ms:performance.now()-t});
        });
        req.on("error",reject);
        req.write("{");
        setTimeout(()=>{mark("final chunk");req.end(JSON.stringify({receipt:offer.receipt}).slice(1))},2700);
      });
      await sleep(Math.max(0,2900-result.ms));
      console.log("loopback",result,events);
      expect(result.status).toBe(503);
      expect(result.ms).toBeLessThan(2250);
    }finally{await target.close()}
  });

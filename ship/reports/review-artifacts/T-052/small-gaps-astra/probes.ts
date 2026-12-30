it.each(["delete","extra","report","repeat"])("Astra writes %s", (kind)=>story(async w=>{
  delete process.env.ASTRA_COUNT;
  process.env.ASTRA_WRITE=kind;
  const [a,b]=w.everyone;
  const f=await w.friends(a,b);
  await w.block(b,a);
  await w.probe(a,b,f);
  if(kind==="repeat")await w.probe(a,b,f);
  if(kind==="extra")expect((await w.eyes.query("SELECT 1 FROM blocks WHERE blocker=$1 AND target=$2",[a.accountId,w.everyone[4].accountId])).rowCount).toBe(1);
}),60000);

it("Astra alarm rejection, query rejection, same-client reuse and independent clients",()=>story(async w=>{
  const events:string[]=[];
  let rejectAlarm=true;
  const watched=w.db.watched(w.suite.pool, async msg=>{
    if(msg)events.push(msg);
    if(msg && rejectAlarm)throw Error("reject alarm");
  });
  const a=await watched.connect(), b=await watched.connect();
  try{
    const one=a.query("SELECT pg_sleep(0.1)");
    await expect(a.query("SELECT 2")).rejects.toThrow("reject alarm");
    rejectAlarm=false;
    const three=a.query("SELECT 3");
    await b.query("SELECT 4");
    await Promise.all([one,three]);
    expect(events.filter(x=>x.includes("second query"))).toHaveLength(2);
    await a.query("BEGIN");
    await expect(a.query("SELECT 1/0")).rejects.toMatchObject({code:"22012"});
    await a.query("ROLLBACK");
    await a.query("SELECT 5");
    expect(events.filter(x=>x.includes("second query"))).toHaveLength(2);
  } finally {a.release();b.release()}
  const {Pool:Pg}=await import("pg");
  const pool=new Pg({connectionString:w.suite.config.DATABASE_URL,max:1,connectionTimeoutMillis:2000});
  const gate=Promise.withResolvers(),entered=Promise.withResolvers();
  let pause=true;
  const p=w.db.watched(pool,async msg=>{
    if(msg)events.push(msg);
    else if(pause){pause=false;entered.resolve();await gate.promise;}
  });
  try{
    const first=p.query("SELECT 1");
    await entered.promise;
    const reused=await p.connect();
    try{await reused.query("SELECT 2")}finally{reused.release()}
    gate.resolve();await first;
    await p.query("SELECT 3");
    expect(events.filter(x=>x.includes("second query"))).toHaveLength(3);
  }finally{gate.resolve();await pool.end()}
}),60000);

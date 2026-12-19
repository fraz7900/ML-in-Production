  it("Astra arrival after absent probe before cleanup delete",async()=>{
    const {a,b,call}=await acceptedCallWithToken(60);
    const p=await intermediary("unavailable");
    const close=media.close;
    try{
      await token(a,call.id);
      media.close=async (id,who)=>{
        await forwardHeld(p);
        expect(await media.probe(id)).not.toBeNull();
        await close(id,who)
      };
      const status=(await block(a,b)).statusCode;
      media.close=close;
      const afterBlock=(await liveKit.listRooms([call.id])).length;
      await retryCleanupNow(call.id);
      const rows=[await cleanupRows(call.id),(await db.pool.query("SELECT nonce FROM room_provisioning WHERE call_id=$1",[call.id])).rowCount];
      console.log({status,afterBlock,rows});
      expect(rows).toEqual([0,0]);
    }finally{media.close=close;p.restore();await close(call.id,[])}
  });
  it("Astra change without registerEvents",async()=>{
    const {Pool}=await import("pg");
    const {change}=await import("./delivery.js");
    const fresh=new Pool({connectionString:db.config.DATABASE_URL});let calls=0;
    try {
      await change(fresh,async(_db,deliver)=>{deliver(["a"],()=>{calls++})});
      await new Promise(resolve=>setTimeout(resolve,100));
      console.log({calls});expect(calls).toBe(1)
    } finally {await fresh.end()}
  });
  it("Astra direct concurrent socket authorization cap",async()=>{
    const users=await Promise.all(Array.from({length:6},()=>deliveryUser()));
    const {Pool}=await import('pg');
    const control=new Pool({connectionString:db.config.DATABASE_URL,max:1});
    const local=new Delivery(undefined);
    const {registerEvents}=await import('./delivery.js');
    const {default:Fastify}=await import('fastify');
    const other=Fastify();
    registerEvents(other,db.pool,local,{check:async()=>{}} as any);
    const prev=origin;
    origin='ws://127.0.0.1:'+await startServer(other,0);
    const watchers=await Promise.all(users.map(u=>watch(u)));
    try{
      await control.query("begin");
      await control.query("select * from sessions where account_id=any($1) for update",[users.map(u=>u.accountId)]);
      const sent=Promise.all(users.map(u=>local.event([u.accountId],{type:'block.applied',accountId:users[0].accountId})));
      await new Promise(resolve=>setTimeout(resolve,300));
      const waiting=(await control.query("select count(*)::int as n from pg_stat_activity where pg_backend_pid()=any(pg_blocking_pids(pid))")).rows[0].n;
      await control.query("rollback");await sent;
      console.log({waiting});expect(waiting).toBe(4);
    }finally{origin=prev;await control.end();watchers.forEach(w=>w.socket.close());await other.close()}
  },12000);

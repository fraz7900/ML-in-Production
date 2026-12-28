  const query = (sql, values=[]) => db.pool.query(sql, values);
  const due = () => query("UPDATE livekit_inbox SET retry_at=clock_timestamp() WHERE state='pending' AND retry_at>clock_timestamp()");
  const rows = async () => (await query("SELECT * FROM livekit_inbox WHERE state='pending'")).rows;
  it("Astra late delete reply in the real adapter, stub transport",async()=>{
    const w=await world();
    const event=started(listed(w));
    await query("INSERT INTO livekit_inbox(event_id,kind,room_name,room_sid,event_created_at) VALUES ($1,'room_started',$2,$3,0)",[event.id,w.id,w.sid]);
    const {joinClock}=await import("./join-phases.js");
    let now=0;
    const spy=vi.spyOn(joinClock,"now").mockImplementation(()=>now);
    const sent=[];
    vi.stubGlobal("fetch",async url=>{
      const method=new URL(url).pathname.split("/").pop();
      sent.push([method,now]);
      if(method==="DeleteRoom"){now=5001;return Response.json({})}
      if(method==="ListRooms")return Response.json({rooms:now===0?[listed(w)]:[]});
      throw Error("unexpected transport");
    });
    try{
      expect(await joinChecker(services(liveKitMedia(db.config))).check(event.id)).toBe("pending");
      console.log("adapter sends",JSON.stringify(sent));
      expect(sent.slice(0,2)).toEqual([["ListRooms",0],["DeleteRoom",0]]);
      expect(await state(event.id)).toMatchObject({state:"pending",attempts:1});
      expect(sent.filter(x=>x[1]>=5000)).toEqual([]);
    }finally{spy.mockRestore();vi.unstubAllGlobals()}
  });
  it("Astra 100 rooms, empty inventory",async()=>{
    const names=Array.from({length:100},()=>newOpaqueId("call"));
    await query("INSERT INTO call_refs(id) SELECT unnest($1::text[])",[names]);
    await query("INSERT INTO livekit_inbox(event_id,kind,room_name,room_sid,event_created_at) SELECT v,'room_started',v,'RM_'||v,0 FROM unnest($1::text[]) v",[names]);
    const on=services();
    for(let p=1;p<=10;p++){
      await retryInbox(on);
      expect(await rows()).toHaveLength(100-10*p);
    }
  });
  it("Astra removal sees both writes committed and no lock, two retry workers",async()=>{
    const w=await world(),fake=media(),on=services(fake);
    const j=joinedEvent(w,"PA_one");
    let people=[j.participant], observed=0, closeEntered=0;
    fake.participants=async()=>people;
    fake.remove=async()=>{
      const saved=await query("SELECT work FROM livekit_inbox WHERE state='pending' ORDER BY work FOR UPDATE NOWAIT");
      if(saved.rows.map(r=>r.work).join()==="check,remove")observed++;
      people=[];
    };
    const client=await db.pool.connect();
    const web=await listener(on);
    try {
      await client.query("BEGIN");
      await database.lockPairKeys(client,[w.caller,w.callee],"exclusive");
      expect((await web.send(j)).status).toBe(204);
      expect(observed).toBe(1);
      const close=fake.close;
      let release;
      const gate=new Promise(r=>{release=r});
      fake.close=async(...args)=>{
        await query("SELECT 1 FROM livekit_inbox WHERE state='pending' FOR UPDATE NOWAIT");
        closeEntered++;
        if(closeEntered===2)release();
        await gate;
        await close(...args);
      };
      await Promise.all([retryInbox(on),retryInbox({...on})]);
      expect(closeEntered).toBe(2);
      expect(await rows()).toEqual([]);
    } finally {await client.query("ROLLBACK");client.release();await web.app.close()}
  });
  it("Astra timeout keeps a row and late reply cannot send a delete",async()=>{
    const w=await world(),fake=media();
    let release;
    const gate=new Promise(r=>{release=r});
    const event=started(listed(w));
    fake.rooms=async()=>{await gate;return rooms};
    const web=await listener(services(fake));
    try{
      expect((await web.send(event)).status).toBe(204);
      expect(await state(event.id)).toMatchObject({state:"pending",attempts:1});
      release();
      await delay(20);
      expect(closed).toHaveLength(0);
      await due();
      await retryInbox(services());
      expect(closed).toEqual([{name:w.id}]);
    }finally{release();await web.app.close()}
  });

  it.each([true,false])("Astra queue stream=%s", async stream=>{
    const w=await world(false);
    const gone=await world();
    const fake=media();
    fake.participants=async()=>Array.from({length:12},(_,i)=>({identity:"p"+(i+1),sid:"s"+(i+1)}));
    fake.remove=async()=>{throw Error("refused")};
    const on=services(fake);
    const addJoins=async n=>{for(let i=0;i<n;i++)await insertJoin(db.pool,w)};
    await query(`INSERT INTO livekit_inbox(event_id,kind,room_name,room_sid,event_created_at,retry_at)
      VALUES ('live','room_started',$1,$2,0,now()-interval '2 hours'),('gone','room_started',$3,$4,0,now()-interval '1 hour')`,[w.id,w.sid,gone.id,gone.sid]);
    if(!stream)await addJoins(20);
    await query(`INSERT INTO livekit_inbox(event_id,kind,work,room_name,room_sid,event_created_at,identity,participant_sid)
      SELECT 'r'||n,'participant_joined','remove',$1,$2,0,'p'||n,'s'||n FROM generate_series(1,12) n`,[w.id,w.sid]);
    const stats=[];
    for(let p=1;p<=24;p++){
      await due();
      if(stream)await addJoins(3);
      await retryInbox(on);
      const result=(await query(`SELECT count(*) filter(where kind='participant_joined' and state='done')::int as joins,
      sum(attempts)::int as tries, min(attempts) filter(where work='remove') as least,
      count(*) filter(where kind='room_started' and state='done')::int as starts FROM livekit_inbox`)).rows[0];
      stats.push([p,result.joins,result.tries,result.least,result.starts]);
    }
    console.log("stream",stream,"pass,joins,tries,min tries,starts",JSON.stringify(stats));
    expect(stats[23][3]).toBeGreaterThan(0);
    if(process.env.REVIEW==="head"){
      expect(stats[0]).toEqual([1,3,7,0,0]);
      if(stream){
        expect(stats[23][4]).toBe(0);
        expect((await state("live")).attempts).toBe(0);
        await due();
        await retryInbox(on);
        expect((await state("live")).state).toBe("done");
        expect((await state("gone")).state).toBe("done");
      }else expect(stats[7][4]).toBe(2);
    }
  });

  it("Astra interrupted refusal rolls back both writes",async()=>{
    const w=await world();
    const j=joinedEvent(w,"PA_test");
    const on=services();
    const item=await insertJoin(db.pool,w);
    await query(`CREATE FUNCTION abort_refusal() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.work='remove' THEN RAISE EXCEPTION 'test'; END IF; RETURN NEW; END $$`);
    await query("CREATE TRIGGER abort_refusal BEFORE UPDATE ON livekit_inbox FOR EACH ROW EXECUTE FUNCTION abort_refusal()");
    try{
      await expect(joinChecker(on).check(item.id)).rejects.toThrow();
      expect((await rows()).map(r=>[r.event_id,r.work])).toEqual([[item.id,"check"]]);
      const fake=media();
      let present=[j.participant];
      fake.participants=async()=>present;
      fake.remove=async()=>{present=[]};
      const web=await listener(services(fake));
      try{
        expect((await web.send(j)).status).toBe(503);
        expect(present).toEqual([]);
        expect((await rows()).map(r=>r.event_id)).toEqual([item.id]);
      }finally{await web.app.close()}
    }finally{await query("ALTER TABLE livekit_inbox DISABLE TRIGGER abort_refusal")}
  });

  it("Astra replay, same SID after completion, new name spellings and empty SID",async()=>{
    const w=await world();
    const j=joinedEvent(w,"PA_a");
    const fake=media();
    let removes=0;
    let people=[j.participant];
    fake.participants=async()=>people;
    fake.remove=async()=>{removes++;people=[]};
    const on=services(fake,"exclusive");
    const web=await listener(on);
    try{
      expect((await web.send({...j,room:{name:w.id,sid:""}})).status).toBe(400);
      expect(await state(j.id)).toBeUndefined();
      for(const name of [w.id+" ",w.id.slice(1),w.id.toUpperCase(),w.id+"x"]){
        const room={...listed(w),name};
        rooms.push(room);
        expect((await web.send(started(room))).status).toBe(204);
      }
      expect((await web.send(j)).status).toBe(204);
      expect((await web.send(j)).status).toBe(204);
      expect(removes).toBe(1);
      expect(closed).toHaveLength(0);
      expect(await rows()).toHaveLength(1);
      await retryInbox(on);
      expect(closed).toEqual([{name:w.id}]);
      expect((await web.send(joinedEvent(w,"PA_b"))).status).toBe(204);
      expect(await rows()).toHaveLength(0);
    }finally{await web.app.close()}
  });

  it("Astra operator query and two servers with a replacement",async()=>{
    const w=await world(), live=await world(false);
    const fake=media();
    const on=services(fake);
    let alerts=0;
    on.warnRoomCleanup=()=>{alerts++};
    on.config.ROOM_CLEANUP_ALERT_ATTEMPTS=1;
    let person={identity:w.identity.callee,sid:"old"};
    fake.participants=async()=>[person];
    fake.remove=async()=>{throw Error("refused")};
    fake.close=async()=>{};
    const sql=`SELECT room_name AS call_id, kind, work, attempts, received_at FROM livekit_inbox i
WHERE state = 'pending' AND alerted AND NOT EXISTS (SELECT 1 FROM calls WHERE id = i.room_name) ORDER BY received_at;`;
    expect((await query(sql)).rows).toEqual([]);
    await query(`INSERT INTO livekit_inbox(event_id,kind,event_created_at,room_name,room_sid,alerted,retry_at)
        VALUES('live','room_started',0,$1,$2,true,now()+interval '1 hour')`,[live.id,live.sid]);
    expect((await query(sql)).rows).toEqual([]);
    await query(`INSERT INTO livekit_inbox(event_id,kind,event_created_at,room_name,room_sid,work,identity,participant_sid)
      SELECT 'swp_'||n,'participant_joined',0,$1,$2,'remove',$3,'old' FROM generate_series(1,2)n`,[w.id,w.sid,person.identity]);
    for(let i=0;i<3;i++){
      await due();
      await Promise.all([retryInbox(on),retryInbox({...on})]);
      expect(alerts).toBe(2);
    }
    person={...person,sid:"replacement"};
    await due();
    let seen=0,unblock;
    const gate=new Promise(r=>{unblock=r});
    fake.participants=async()=>{
      if(++seen===2)unblock();
      await gate;
      return [person];
    };
    await Promise.all([retryInbox(on),retryInbox({...on})]);
    console.log("after replacement",(await rows()).map(r=>[r.kind,r.work,r.participant_sid,r.attempts]),alerts);
    expect(seen).toBeGreaterThanOrEqual(2);
    expect((await rows()).map(r=>r.participant_sid)).toEqual(["replacement"]);
    await retryInbox(on);
    await retryInbox(on);
    const stuck=(await query(sql)).rows;
    console.log("operator",stuck.map(r=>[r.kind,r.work,r.attempts]),"alerts",alerts);
    expect(stuck).toHaveLength(2);
    expect(stuck.every(r=>r.call_id===w.id)).toBe(true);
    expect(alerts).toBe(4);
    rooms=[listed(live)];
    await due();
    await retryInbox(on);
    expect((await query(sql)).rows).toEqual([]);
    expect(rooms).toEqual([listed(live)]);
  });

  it.each(["COMMIT","ROLLBACK"])("Astra lock wait deletion %s",async finish=>{
    const w=await world(false);
    const client=await db.pool.connect();
    const fake=media();
    const on=services(fake);
    const event=started(listed(w));
    const web=await listener(on);
    let sending;
    try{
      await client.query("BEGIN");
      await client.query("DELETE FROM call_participants WHERE call_id=$1",[w.id]);
      await client.query("DELETE FROM calls WHERE id=$1",[w.id]);
      sending=web.send(event);
      await expect.poll(async()=>(await db.pool.query(`SELECT 1 FROM pg_stat_activity WHERE datname=current_database()
       AND application_name=current_setting('application_name') AND wait_event_type='Lock' AND query LIKE 'SELECT 1 FROM calls WHERE id%FOR UPDATE%'`)).rowCount,{timeout:3500}).toBe(1);
      await client.query(finish);
      expect((await sending).status).toBe(204);
      expect(closed).toHaveLength(finish==="COMMIT"?1:0);
      expect((await state(event.id)).state).toBe("done");
      if(finish==="COMMIT")await expect(query(`INSERT INTO calls(id,friendship_id,caller,callee,state,created_at,ring_expires_at)
        VALUES ($1,$2,$3,$4,'ended',now(),now())`,[w.id,w.friendship,w.caller,w.callee])).rejects.toMatchObject({constraint:"call_refs_pkey"});
    }finally{await client.query("ROLLBACK");client.release();await sending;await web.app.close()}
  });


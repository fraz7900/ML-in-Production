  // Freeze the first report at the last millisecond before the NY DST fold.
  it.each([1, 0, -5000, "explicit tie"])("Astra 782 delta %s", async delta => {
    const a=await t.account(), b=await t.account()
    const ids=(await t.sql("SELECT id FROM unnest($1::text[]) AS x(id) ORDER BY id DESC",[[newOpaqueId("rpt"),newOpaqueId("rpt")]])).map(r=>r.id)
    const base=Date.parse("2026-11-01T05:59:59.999Z")+[1,0,-5000,"explicit tie"].indexOf(delta)*10000
    const stamp=delta==="explicit tie" ? {created_at:new Date(base-123456)} : {}
    const spy=vi.spyOn(Date,"now").mockReturnValue(base+3600000)
    try {
      await t.report(a,b,{id:ids[0],text:"FirstReportMarker",...stamp})
      if(typeof delta==="number") spy.mockReturnValue(base+3600000+delta)
      await t.report(a,b,{id:ids[1],text:"SecondReportMarker",...stamp})
    } finally {spy.mockRestore()}
    const reader={staff:"s1",account:a.id}
    const old=process.env.ASTRA_BASE==="yes"
    const expected=delta==="explicit tie" ? [base-123456,base-123456] :
      [base,base+(old?delta:1)]
    const ordered=expected[0]<expected[1]?ids:[...ids].reverse()
    for(const zone of ["Asia/Kathmandu","America/New_York","UTC"]){
      await t.sql("SET TIME ZONE '"+zone+"'")
      const rows=await t.sql("SELECT id,created_at,current_setting('TimeZone') AS tz FROM reports ORDER BY created_at,id")
      expect(rows.map(r=>r.tz)).toEqual([zone,zone])
      expect(ids.map(id=>rows.find(r=>r.id===id).created_at.getTime())).toEqual(expected)
      expect(rows.map(r=>r.id)).toEqual(ordered)
      expect((await t.shown(listReports(t.pool,reader))).list[0].reportId).toBe(ordered[0])
      expect(await t.shown(livePairOf(t.pool,reader,ids[0]))).toEqual(ordered)
    }
    const out = await play(["1", "1", "yes", "m", "no", "", "b", "b", "q"], t.pool, {}, { account: a.id });
    const afterDecline = pagesOf(out).filter((page) => page.includes("Not read."));
    expect(afterDecline).toHaveLength(2);
    console.log({old,delta,expected,markers:afterDecline.map(p=>p.match(/(First|Second)ReportMarker/g))})
    for (const screen of afterDecline) {
      if(delta==="explicit tie"){
        expect(screen).toContain("SecondReportMarker")
        expect(screen).not.toContain("FirstReportMarker")
      } else {
        expect(screen).toContain("FirstReportMarker");
        expect(screen).not.toContain("SecondReportMarker");
      }
    }
  });
  it("Astra 782 burst and explicit overrides", async ()=>{
    const a=await t.account(),b=await t.account()
    expect(await t.sql("SELECT id FROM reports")).toEqual([])
    const start=Date.parse("2026-11-02T00:00:00Z")
    const spy=vi.spyOn(Date,"now").mockReturnValue(start)
    const written=[]
    try{
      for(let i=0;i<128;i++){
        if(i===40) spy.mockReturnValue(start-1000)
        if(i===60) await t.report(a,b,{text:"override",created_at:new Date(start+9999)})
        written.push(await t.report(a,b))
      }
      spy.mockReturnValue(start+60000)
      written.push(await t.report(a,b))
    }finally{spy.mockRestore()}
    const rows=await t.sql("SELECT id,created_at FROM reports ORDER BY created_at,id")
    expect(rows.at(-1).created_at.getTime()).toBe(start+9999)
    expect(rows.slice(0,-1).map(r=>r.id)).toEqual(written)
    expect(rows.slice(0,-1).map(r=>r.created_at.getTime()-start+3600000)).toEqual([...Array.from({length:128},(_,i)=>i+Number(i>=60)),60000])
  });


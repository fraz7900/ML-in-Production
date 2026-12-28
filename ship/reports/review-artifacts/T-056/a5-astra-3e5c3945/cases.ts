it("ASTRA compares nondefault pool decisions with exact arithmetic", () => {
  let checked = 0;
  for (const [fg,m,d,p] of [[8,1,1,2],[19,11,7,6],[10,3,6,3],[10,3,6,4],[10,3,9007199254740962,3],[10,3,9007199254740961,3],[10,3,9007199254740959,3]]) {
    for(const FILES of ["on","off"] as const) {
      const required = BigInt(fg)+BigInt(m)+BigInt(d)+BigInt(p)+13n+(FILES==="on"?3n:0n);
      for(const cap of [required-1n,required,required+1n,9007199254740991n]){
        if(cap>9007199254740991n) continue;
        const settings={DB_FOREGROUND_POOL_SIZE:String(fg),DB_MAINTENANCE_POOL_SIZE:String(m),
          DB_DELIVERY_POOL_SIZE:String(d),DB_PRE_AUTH_POOL_SIZE:String(p),DB_MAX_CONNECTIONS:String(cap),FILES,...LIMITS};
        expect(word(settings),JSON.stringify(settings)).toBe(cap<required?"startup_failed":FILES==="on"?"files_not_built":"starts");
        checked++;
      }
    }
  }
  console.log("COMPARED",checked);
});
it.each(LIMIT_NAMES)("ASTRA rejects a fractional %s just below 1", name => {
  expect(word({ FILES:"off",[name]:"0.99999999999999999" })).toBe("startup_failed");
});
it("ASTRA waits for the last pool and reports by order when two reject", async()=>{
  const db=await isolatedDatabase();
  const seen:string[]=[];
  const end=Pool.prototype.end;
  const spy=vi.spyOn(Pool.prototype,"end").mockImplementation(async function(this:Pool){
    const name=this.options.application_name;
    await end.call(this);
    if(name==="yaarian_ready") await new Promise(r=>setTimeout(r,75));
    if(name==="yaarian_files") await new Promise(r=>setTimeout(r,175));
    seen.push(name);
    if(name==="yaarian_ready"||name==="yaarian_delivery") throw Error(name);
  });
  try{
    const app=buildApp({config:{...db.config,FILES:"on"},redisPrefix:db.redisPrefix});
    await app.ready();
    await expect(app.close()).rejects.toThrow("yaarian_ready");
    expect(seen.at(-1)).toBe("yaarian_files");
    expect(new Set(seen).size).toBe(6);
    expect(seen).toHaveLength(6);
  }finally{spy.mockRestore();await db.close();}
});

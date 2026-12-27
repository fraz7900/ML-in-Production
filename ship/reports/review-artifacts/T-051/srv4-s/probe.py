from run import change, shutdown, lock, app

observe=[
    ('const dbUrl = new URL(suite.config.DATABASE_URL);','''const began = performance.now();
    const say=(...args:unknown[])=>console.log(new Date().toISOString(),Math.round(performance.now()-began),...args);
    say(mode,"begin");
    const dbUrl = new URL(suite.config.DATABASE_URL);'''),
    ('child.stdout?.on','''say("child",child.pid,"proxy",proxy?.port);
      child.on("close",()=>say("child closed",child?.pid));
      child.stdout?.on'''),
    ('end: () => { server.close();','''end: () => { server.close(()=>console.log("proxy closed",addr.port));'''),
    ('const controller = new AbortController();','''say(step,"begin");
      const controller = new AbortController();'''),
    ('controller.abort();','''controller.abort(); say(step,"end");'''),
    ('if (errors.length === errorsBeforeCleanup) return;', '''say("folder removed",!process.getBuiltinModule("fs").existsSync(folder),"errors",errors.map(e=>String(e)));
      if (errors.length === errorsBeforeCleanup) return;'''),
]
def compare_ready(label):
    change(label,app[4:],[
        ('  it("591:', '''  it.each(["normal","same-turn","next-turn","100ms"])("review timing %s", async (which) => {
    const pending=Promise.withResolvers<void>();
    const atPing=Promise.withResolvers<void>();
    vi.spyOn(Redis.prototype,"ping").mockImplementationOnce(async()=>{atPing.resolve(); await pending.promise; return "PONG";});
    const instance=buildApp({config:db.config,pool:db.pool,maintenance:true,redisPrefix:db.redisPrefix});
    const events:string[]=[];
    instance.addHook("preClose",async()=>{events.push("preClose")});
    const ready=Promise.resolve(instance.ready());
    await atPing.promise;
    const realInterval=globalThis.setInterval;
    const timers=vi.spyOn(globalThis,"setInterval").mockImplementation((fn,ms,...rest)=>{
      events.push("interval "+ms);return realInterval(fn,ms,...rest);
    });
    const cleared=vi.spyOn(globalThis,"clearInterval");
    const close=()=>{events.push("call close");return instance.close();};
    try {
      const closing=which==="normal"?undefined:close();
      if(which==="next-turn") await new Promise(resolve=>setImmediate(resolve));
      if(which==="100ms") await new Promise(resolve=>setTimeout(resolve,100));
      events.push("release ping");
      pending.resolve();
      await ready;
      await (closing??close());
      const missed=timers.mock.results.filter(r=>!cleared.mock.calls.some(([t])=>t===r.value));
      console.log(which,events,"uncleared",missed.length);
      expect(missed.length).toBe(0);
      if(which==="normal")expect(timers.mock.calls.length).toBeGreaterThanOrEqual(5);
      else expect(timers.mock.calls.length).toBe(0);
    }finally{
      pending.resolve();
      vi.restoreAllMocks();
      await instance.close();
    }
  });
  it("591:''')
    ],app,"-t","review timing")
if __name__=="__main__":
    compare_ready("ready")
    change("timed",shutdown[4:],observe,shutdown,"-t","571:|582:|DB falls silent")
    change("slow",shutdown[4:],observe+[
        ('while (!out.includes','await pause(7300); say("after scheduling delay"); while (!out.includes')
    ],shutdown,"-t","571: bounds a stalled registration")
    change("note",lock[4:],[
        ('const sources = productionSources();','''const sources = productionSources();
    sources.set("staff/read.ts",sources.get("staff/read.ts")+'\\nawait db.query("SELECT 1 FROM account_erasures /* no INSERT */");');''')
    ],lock,"-t","reports the S0")

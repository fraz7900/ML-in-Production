import {it,expect,vi} from "vitest";
import {buildApp,createAppPool} from "./app.js";
import {isolatedDatabase,testDatabaseUrl} from "./test-db.js";
import {idleMedia} from "./pair-lock-harness.js";
import {runSmallCleanOnce} from "./auth/small-clean.js";
import * as small from "./auth/small-clean.js";
import {Redis} from "ioredis";
it("late redis after timed out startup and close",async()=>{
 const suite=await isolatedDatabase();
 const pinged=Promise.withResolvers<void>(),pong=Promise.withResolvers<void>();
 vi.spyOn(Redis.prototype,"ping").mockImplementationOnce(async()=>{pinged.resolve();await pong.promise;return "PONG"});
 const start=vi.spyOn(small,"startSmallClean");
 vi.useFakeTimers({toFake:["setTimeout","clearTimeout","setInterval","clearInterval"]});
 const app=buildApp({config:suite.config,pool:suite.pool,maintenance:true,media:idleMedia,redisPrefix:suite.redisPrefix});
 try{
 const ready=Promise.resolve(app.ready()).then(()=>true,()=>false);
 await pinged.promise;await vi.advanceTimersByTimeAsync(11000);expect(await ready).toBe(false);
 vi.useRealTimers();vi.useFakeTimers({toFake:["setInterval","clearInterval"]});
 await app.close();
 const timers=vi.spyOn(globalThis,"setInterval");
 pong.resolve();await new Promise(r=>setImmediate(r));
 expect(start).not.toHaveBeenCalled();
 console.log("late timers after completed close",timers.mock.calls.map(([fn,delay])=>[delay,String(fn).slice(0,60)]));
 expect(timers.mock.calls).toHaveLength(0);
 }finally{vi.useRealTimers();vi.restoreAllMocks();await suite.close()}
});

import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { PairLockScenario, tableLock } from "./pair-lock-harness.js";
import { isolatedDatabase } from "./test-db.js";
it("1201: a redundant OFF cannot hold up the other party's v3 GET behind a table writer fence", async () => {
  const suite = await isolatedDatabase();
  const s = new PairLockScenario({...suite,config:{...suite.config,CONSENT_V3_ENABLED:true}});
  try {
    const [f,v] = await s.users(2);
    const id = await s.callEnabled(f!,v!);
    const [friend,gate,viewer] = [s.role("friend"),s.role("gate"),s.role("viewer")];
    const off = () => s.send(friend,"PUT",`/v2/friendships/${id}/call-consent`,f,{friendshipId:id,enabled:false});
    expect((await off()).statusCode).toBe(200);
    const held = await s.hold(gate,[tableLock("consents")]);
    const result = s.start(off);
    await s.until("OFF complete or waiting for DELETE",async()=>result.done || (await s.blockedBackends(friend,gate)).length>0);
    const get = s.start(async()=>viewer.app.inject({method:"GET",url:`/v3/friendships/${id}/call-consent`,
      headers:{authorization:`Bearer ${v!.sessionToken}`,"consent-writer":randomUUID()}}));
    await new Promise(resolve=>setTimeout(resolve,300));
    const blocked = (await s.blockedBackends(viewer,friend)).length;
    const status = (await get.promise).statusCode;
    await held.release();
    expect((await result.promise).statusCode).toBe(200);
    expect({blocked,status}).toEqual({blocked:0,status:200});
  } finally {await s.finish();await suite.close();}
},20000);

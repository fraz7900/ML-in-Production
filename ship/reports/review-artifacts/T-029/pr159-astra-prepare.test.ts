// Place beside pair-lock-harness.ts. Run vitest run src/pr159-astra-prepare.test.ts
import { it, expect } from "vitest";
import { PairLockScenario, idleMedia } from "./pair-lock-harness.js";
import { isolatedDatabase } from "./test-db.js";

it("1785 a repeat accept probing uncertain provisioning must not hold P",async()=>{
  const suite=await isolatedDatabase();
  let entered=false;
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const s=new PairLockScenario(suite,{},{
    ...idleMedia,
    open: async()=>{throw new Error("ambiguous");},
    probe: async()=>{entered=true;await gate;return null;},
  });
  try {
    const [a,b]=await s.users(2);
    const id=await s.callEnabled(a!,b!);
    const setup=s.role("setup"), repeat=s.role("repeat"), blocker=s.role("blocker");
    const made=await s.send(setup,"POST","/v1/calls",a,{friendshipId:id});
    expect(made.statusCode).toBe(201);
    const callId=made.json<{id:string}>().id;
    const accept=()=>s.send(repeat,"POST",`/v1/calls/${callId}/actions`,b,{callId,action:"accept"});
    expect((await accept()).statusCode).toBe(503);
    const pending=s.start(accept);
    await s.until("probe",async()=>entered);
    const verdict=await s.observe(blocker,repeat,()=>s.send(blocker,"POST","/v1/blocks",a,{accountId:b!.accountId}),
      async()=>Boolean((await suite.pool.query("SELECT 1 FROM blocks WHERE blocker=$1 AND target=$2",[a!.accountId,b!.accountId])).rowCount));
    release();
    await pending.promise;
    expect(verdict.kind).toBe("completed");
  } finally {
    release();
    await s.finish();
    await suite.close();
  }
},90000);

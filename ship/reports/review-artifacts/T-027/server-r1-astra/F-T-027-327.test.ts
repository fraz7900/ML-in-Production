import { expect, it, vi } from "vitest";
import { Client } from "pg";
import { appendFileSync } from "node:fs";
import { unfriendWorld } from "./test-unfriend.js";
import { endedAtSql, endedForGoodAtSql } from "./erase/ended.js";

it.each(["before", "lost-ack", "cleanup"])("connection lost %s", async phase => {
  const w = await unfriendWorld();
  try {
    const c = await w.call("accepted");
    const original = Client.prototype.query;
    let client;
    let failed = false;
    const spy = vi.spyOn(Client.prototype,"query").mockImplementation(function(...args) {
      const text = args[0]?.text ?? args[0];
      if (/UPDATE friendships SET removed_at/.test(text)) client = this;
      const error = () => {
        failed = true;
        throw Object.assign(new Error("simulated disconnect"), {code: "08006"});
      };
      if (client && !failed) {
        if (client === this && text === "COMMIT") {
          if (phase === "before") return error();
          if (phase === "lost-ack") return original.apply(this,args).then(error);
        }
        if (phase === "cleanup" && /SELECT id FROM calls WHERE id = \$1 FOR NO KEY UPDATE/.test(text)) return error();
      }
      return original.apply(this,args);
    });
    const r = await w.remove(c.caller,c.friendshipId);
    spy.mockRestore();
    expect(failed).toBe(true);
    const saved = phase !== "before";
    const result = [r.statusCode, await w.stored(c.friendshipId), await w.callState(c.id), await w.cleanups(c.id)];
    appendFileSync("../../../../observations.jsonl",JSON.stringify({phase,result})+"\n");
    expect(result).toEqual([phase === "cleanup" ? 204 : 500,
      {removed:saved,consents:saved?0:2},saved?"ended":"accepted",saved?[{attempts:0}]:[]]);
    expect((await w.remove(c.caller,c.friendshipId)).statusCode).toBe(204);
  } finally { await w.close(); }
},60_000);

it("old id, first and repeated answers",async()=>{
  const w = await unfriendWorld();
  try {
    const times = {};
    for (let i=0;i<6;i++) for (const state of ["block","closed","suspended","active"]) {
      const {x,y,id} = await w.friends();
      if (state === "block") expect((await w.people.block(y,x)).statusCode).toBe(204);
      if (state === "closed") expect((await w.people.send("DELETE","/v1/account",y)).statusCode).toBe(200);
      if (state === "suspended") await w.sql("UPDATE accounts SET status='suspended' WHERE id=$1",[y.accountId]);
      const ends = () => w.sql(`SELECT (${endedAtSql("f","$2")})::text AS seen, (${endedForGoodAtSql("f")})::text AS permanent FROM friendships f WHERE id=$1`,[id,y.accountId]);
      const prior = await ends();
      for (const key of [state,state+" again"]) {
        const start = performance.now();
        const reply = await w.remove(x,id);
        (times[key] ??= []).push(+(performance.now()-start).toFixed(2));
        expect([reply.statusCode,reply.body]).toEqual([204,""]);
      }
      const after = await ends();
      if (state === "closed" || state === "block") expect(after).toEqual(prior);
      else expect(after[0].permanent).toBeTruthy();
    }
    appendFileSync("../../../../observations.jsonl",JSON.stringify(times)+"\n");
  } finally { await w.close(); }
},90_000);


// Run from worktree root with Vitest --globals. No LiveKit, one isolated DB schema.
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.ts";
import { createWorld, insertJoin } from "../../projects/yaarian/services/backend/src/join-fixtures.ts";
import { createOccupancy } from "../../projects/yaarian/services/backend/src/rooms/occupancy.ts";
import { processInboxEvent, drainDetached } from "../../projects/yaarian/services/backend/src/rooms/join-check.ts";
import { Delivery } from "../../projects/yaarian/services/backend/src/delivery.ts";

it("first room becomes ready across the first poll, visitor returns in that same room", async () => {
  const db = await isolatedDatabase();
  try {
    const pool = db.pool;
    const results = {};
    for (const order of ["readyBeforeRead", "readyDuringList", "readyAfterNullLook"]) {
      const w = await createWorld(pool);
      const occupancy = createOccupancy();
      let ready = order === "readyBeforeRead";
      if (!ready) await pool.query("UPDATE calls SET room_ready_at=NULL,room_sid=NULL,room_nonce=NULL,room_provisioned_once=false WHERE id=$1", [w.id]);
      const room = { name:w.id, sid:w.sid, metadata:w.nonce };
      const media = {
        rooms: async () => {
          if (!ready && order === "readyDuringList") await openAndVisit();
          return ready ? [room] : [];
        },
        participants: async () => [],
        close: async () => {},
        probe: async () => ({sid:w.sid, nonce:w.nonce})
      };
      const services = {pool, config:db.config, occupancy, delivery:new Delivery(undefined), media,
        warnRoomCleanup:()=>{}, warnUnpersistedRemoval:()=>{}};
      async function visit() {
        const event = await insertJoin(pool,w);
        expect(await processInboxEvent(services,event.id)).toBe("allowed");
        await drainDetached(services);
      }
      async function openAndVisit() {
        await pool.query("UPDATE calls SET room_ready_at=clock_timestamp(), room_sid=$2, room_nonce=$3, room_provisioned_once=true WHERE id=$1",[w.id,w.sid,w.nonce]);
        ready = true;
        await visit();
      }
      if (ready) await visit();
      for (let t=0;t<=63;t+=3) {
        await occupancy.pass(services,()=>t*1000);
        if (!ready) await openAndVisit();
        if (t===27) await visit(); // return between t=27 and t=30
        const state = (await pool.query("SELECT state FROM calls WHERE id=$1",[w.id])).rows[0].state;
        if (state==="ended") { results[order]=t; break; }
      }
    }
    expect(results).toEqual({readyBeforeRead:30, readyDuringList:33, readyAfterNullLook:33});
  } finally { await db.close(); }
},15000);

it("stable room: 2000 short-visit schedules with or without errors", async () => {
  let seed=23911;
  const rand=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n);
  for(let k=0;k<2000;k++){
    const o=createOccupancy(), seen=new Set();
    let since, last, end, expected, t, phase, who, fail, stale;
    function arrive(p){
      if(phase!==p)return;
      if(!seen.has(who)){
        seen.add(who); since=undefined;
        if(p===3)stale=true;
      }
      o.arrived("c",who);
    }
    const services={
      pool:{ query:async()=>{arrive(1);return {rows:[{id:"c",room_sid:"s"}]}},
        connect:async()=>{end=t;throw Error("due")} },
      media:{rooms:async()=>{arrive(2);if(fail===1)throw Error("unknown");return [{name:"c"}]},
        participants:async()=>{arrive(3);if(fail===2)throw Error("unknown");return []}}
    };
    for(t=0;t<=120;t+=3){
      who=rand(11)<5?"a":"b"; phase=t>48?9:rand(7); fail=k%2 && t<60?rand(12):0;
      stale=false;arrive(0);
      try{ await o.pass(services,()=>t*1000) }catch(e){if(!["unknown","due"].includes(e.message))throw e}
      if(fail!==1 && fail!==2 && !stale){
        if(since===undefined || t-last>10)since=t;
        last=t;
        // connect() measures the attempt, before the under-lock arrival guard.
        if(t-since>=30)expected=t;
      }
      if(end!==undefined || expected!==undefined)break;
    }
    if(end!==expected || end===undefined) throw Error(JSON.stringify({k,end,expected}));
  }
},15000);

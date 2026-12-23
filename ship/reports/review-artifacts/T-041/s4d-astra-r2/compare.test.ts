// T-041 S4d, Opus review round 2: "calls that may be due are asked last". The real loop on its real timer (fake clock), a
// stand-in pool: reaching pool.connect() means that this call's end began; it is then taken as ended.
import { afterEach, describe, expect, it, vi } from "../../projects/yaarian/node_modules/vitest/dist/index.js";

import type { Media } from "../../projects/yaarian/services/backend/src/rooms/media.js";
import { createOccupancy, startOccupancy } from "../../projects/yaarian/services/backend/src/rooms/occupancy.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";
import { useBackend } from "./stubs.js";

const TIMEOUT_MS = 2_000;
const sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
const hang = async (): Promise<never> => { await sleep(TIMEOUT_MS); throw new Error("timeout"); };

function server(ids: string[], participants: Media["participants"]) {
  const ended = new Map<string, number>();
  const codes: string[] = [];
  const from = performance.now();
  let endTakes = 5;
  const live = () => ids.filter((id) => !ended.has(id));
  useBackend({
    change: async (operation) => { // the clean-up runs only after an end
      const before = ended.size;
      const result = await operation({ query: async () => undefined }, () => undefined);
      await sleep(ended.size > before ? endTakes : 2);
      return result;
    },
    lockCall: async (_db, id) => ({ call: { id }, now: new Date(0) }),
    current: async (_db, id) => ({ state: "accepted", room_sid: `RM_${id}` }),
    finishCall: async (_db, { id }) => { ended.set(id, Math.round((performance.now() - from) / 1000)); },
  });
  const services = {
    pool: { query: async () => ({ rows: live().map((id) => ({ id, room_sid: `RM_${id}` })) }) },
    media: { rooms: async () => live().map((name) => ({ name, sid: `RM_${name}`, metadata: "" })), participants },
    warnOccupancy: (code: string) => { codes.push(code); },
  } as unknown as Services;
  return { services, ended, codes, cleanUpTakes: (ms: number) => { endTakes = ms; } };
}
const list = (...identities: string[]) => identities.map((identity) => ({ identity, sid: identity }));


import * as old from "./old.js";
it("pre-watch and repeated visits",async()=>{
 for(const name of ["previous","current"]){
  for(const mode of ["before","between","during"]){
   vi.useFakeTimers();
   const occ=name==="previous"?old.createOccupancy():createOccupancy();
   let tick=0;
   const s=server(["c"],async()=>{if(mode==="during"&&tick>0)occ.arrived("c","a");return []});
   if(mode==="before")occ.arrived("c","a");
   for(tick=0;tick<=180000&&!s.ended.size;tick+=3000){
    if((mode==="before"&&tick===30000)||(mode==="between"&&tick>0))occ.arrived("c","a");
    const pass=occ.pass(s.services,()=>tick);
    await vi.advanceTimersByTimeAsync(3000);await pass;
   }
   console.log(name,mode,s.ended.get("c")??"still active");
   vi.useRealTimers();
  }
 }
});
it("differential room delays",async()=>{
 const reg=[],fixed=[],both=[];
 for(const n of [8,15,16,23,24,31,32,35,39,40,47]){
 for(const kind of ["hang","mix","slow","burst"]){
 for(const place of [0,n]){
  const ends=[];
  for(const version of [old,{createOccupancy,startOccupancy}]){
   vi.useFakeTimers();
   const ids=Array.from({length:n},(_,i)=>String(i));ids.splice(place,0,"c");
   const start=performance.now();
   const s=server(ids,async id=>{
    if(id==="c"){await sleep(10);return []}
    const time=performance.now()-start;
    if(time<10000){await sleep(5);return list("a")}
    if(kind==="hang"||kind==="mix"&&Number(id)%3!==0)return hang();
    if(kind==="burst"&&Math.floor(time/12000)%2===0)return hang();
    await sleep(1800);return list("a","b");
   });
   const loop=version.startOccupancy(s.services,version.createOccupancy());
   await vi.advanceTimersByTimeAsync(240000);const closing=loop.close();await vi.advanceTimersByTimeAsync(20000);await closing;
   ends.push(s.ended.get("c")??null);
   vi.useRealTimers();
  }
  if(ends[0]&&!ends[1])reg.push({n,kind,place,ends});
  else if(!ends[0]&&ends[1])fixed.push({n,kind,place,ends});
  else if(!ends[0]&&!ends[1])both.push({n,kind,place,ends});
 }
 }}
 console.log(JSON.stringify({reg,fixed:fixed.length,both:both.length}));
 expect(reg).toHaveLength(0);
},60000);

import {createOccupancy} from "../../projects/yaarian/services/backend/src/rooms/occupancy.js";
const fake = vi.hoisted(() => ({ locked: (): void => undefined, ended: false, sid: "r" }));
vi.mock("../../projects/yaarian/services/backend/src/calls/routes.js", () => ({
  lockCall: async () => { fake.locked(); return { call: {}, now: new Date(0) }; },
  finishCall: async () => { fake.ended = true; },
  callDeadline: () => Infinity,
}));
vi.mock("../../projects/yaarian/services/backend/src/db.js", () => ({ one: async () => ({ state: "accepted", room_sid: fake.sid }) }));
vi.mock("../../projects/yaarian/services/backend/src/delivery.js", () => ({
  change: async (_pool: unknown, operation: (db: unknown, deliver: unknown) => Promise<unknown>) =>
    operation({ query: async () => undefined }, () => undefined),
}));

const identities = (mask: number) => ["a", "b"].filter((_, index) => mask & (1 << index));

// One call over two people; bit 1 of a mask is "a", bit 2 is "b". `move` changes who is there and tells the loop about
// everybody who came in, as the join check does.
function room(occupancy: () => Occupancy, onList: () => void, down: () => boolean) {
  let current = 3;
  const move = (mask: number) => {
    for (const identity of identities(mask & ~current)) occupancy().arrived("c", identity);
    current = mask;
  };
  const services = {
    pool: { query: async () => ({ rows: [{ id: "c", room_sid: fake.sid }] }) },
    media: {
      rooms: async () => [{ name: "c" }],
      participants: async () => {
        if (down()) throw new Error("unknown");
        const list = identities(current).map((identity) => ({ identity, sid: identity }));
        onList();
        return list;
      },
    },
  } as unknown as Services;
  return { services, move, start: (mask: number) => { current = mask; }, here: () => current };
}


it("first overlap, two arrivals, restart and room change",async()=>{
 let runs=0;
 for(const phase of ["before","inflight","after","lock"])
 for(const mode of ["same","restart","repair"])
 for(const start of [0,1,2])
 for(const leave of [0,1,2])
 for(const stay of [1,2,3])
 for(let errors=0;errors<32;errors++){
  let o=createOccupancy(), now=0, joined=-1, end=-1;
  Object.assign(fake,{ended:false,sid:"r",locked:()=>{}});
  const arrive=()=>{if(joined<0){joined=now;call.move(3)}};
  const call=room(()=>o,()=>{if(now===30000&&phase==="inflight")arrive()},()=>{
    if(now<30000||now>=45000)return false;
    const fail=Boolean(errors & (1<<((now-30000)/3000)));
    if(fail&&now===30000&&phase==="inflight")arrive();
    return fail;
  });
  call.start(start);
  for(now=0;now<=90000;now+=3000){
   if(now===30000){
    if(mode==="restart")o=createOccupancy();
    if(mode==="repair")fake.sid="r2";
    if(phase==="before")arrive();
    if(phase==="lock")fake.locked=arrive;
   }
   if(now===30000+stay*3000)call.move(leave);
   await o.pass(call.services,()=>now).catch(e=>{if(e.message!=="unknown")throw e});
   if(fake.ended){end=now;break}
   if(now===30000&&joined<0)arrive();
  }
  runs++;
  if(end<30000+stay*3000+29750 && !(phase==="after"&&end===30000&&joined<0)){
    throw Error(JSON.stringify({phase,mode,start,leave,stay,errors,joined,end}));
  }
 }
 console.log({runs});
},60000);
it.each(["between","during","once","two"])("never shown, approvals %s",async mode=>{
 let o=createOccupancy(),now=0;
 Object.assign(fake,{ended:false,sid:"r",locked:()=>{}});
 const approve=()=>o.arrived("c","a");
 const call=room(()=>o,()=>{if(mode==="during"&&now>0)approve()},()=>false);
 call.start(0);
 for(now=0;now<=180000;now+=3000){
  if((mode==="between"&&now>0)||now===27000)approve();
  if(mode==="two"&&now===54000)o.arrived("c","b");
  await o.pass(call.services,()=>now);if(fake.ended)break;
 }
 console.log(mode,now);
 expect(now).toBe(({between:33000,during:183000,once:57000,two:84000})[mode]);
});

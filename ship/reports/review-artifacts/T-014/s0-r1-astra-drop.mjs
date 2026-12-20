// Node 24, repo root. Execute the actual M1 delivery queue with a full backlog.
// Model only the caller triggers specified in lines 113-121 and T-015's ring timer.
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { setImmediate as tick } from "node:timers/promises";
import assert from "node:assert/strict";
const source = readFileSync("projects/yaarian/services/backend/src/delivery.ts", "utf8");
const code = source.slice(source.indexOf("const WORKERS"), source.indexOf("export class Delivery {"));
const { DeliveryQueue, capacity } = Function(stripTypeScriptTypes(code,{mode:"transform"})
  .replaceAll("export ", "") + "\nreturn {DeliveryQueue,capacity:MAX_PENDING_DELIVERIES}")();
async function schedule(full) {
  let drops = 0, gets = 0, delivered = 0;
  const queue = new DeliveryQueue(() => drops++);
  // t=0: established socket, foreground, successful create showing ringing
  let slot = "outgoingRinging";
  const get = () => { gets++; return {state:"accepted", acceptedByThisSession:false}; };
  const reconcile = () => {
    if (slot === "outgoingRinging" && get().state === "accepted") slot = "joining";
  };
  // t=3s: accepted and room ready. No later connect, reconnect or foreground.
  if (full) for (let i=0; i<capacity; i++)
    queue.enqueue({account:String(i),run(){delivered++;}});
  queue.enqueue({account:"0",run:reconcile}); // one call.accepted, no accept push or replay
  await tick();
  assert.equal(delivered, full ? capacity : 0);
  assert.equal(drops, Number(full));
  // t=60s: T-015 rule 5.
  if (slot === "outgoingRinging") slot = "ended(expired)";
  return {drops, gets, slot};
}
const normal = await schedule(false), lost = await schedule(true);
console.log({normal,lost});
assert.equal(normal.slot,"joining");
assert.equal(lost.slot,normal.slot,"dropped call.accepted changes the originating caller's outcome");

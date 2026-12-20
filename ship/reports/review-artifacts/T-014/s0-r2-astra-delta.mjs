// Node 24 from repository root, 2088326. Reuse round-1 fixtures unchanged.
// The controller and revision guards below model the proposed rules, not deployed code.
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
const doc = readFileSync("projects/yaarian/docs/accept-marker-design.md","utf8").replace(/\s+/g," ");
const source = name => readFileSync(new URL("./s0-r1-astra-"+name+".mjs",import.meta.url),"utf8");
const run = async src => import("data:text/javascript;base64,"+Buffer.from(src).toString("base64"));
assert.match(doc,/two seconds after entry and after each settled read/);
await run(source("drop")
  .replace('let slot = "outgoingRinging";',`
  let slot = "outgoingRinging", now = 2, joins = 0;
  let generation = 1;
  function settle(gen, id, state) {
    if (slot === "outgoingRinging" && gen === generation && id === 1 &&
        now < 60 && state === "accepted") { joins++; slot = "joining"; }
  }`)
  .replace('return {state:"accepted"', 'return {state:now < 3 ? "ringing" : "accepted"')
  .replace('if (slot === "outgoingRinging" && get().state === "accepted") slot = "joining";',
    'if (slot === "outgoingRinging" && now < 60) settle(generation,1,get().state);')
  .replace('// t=3s:', 'reconcile(); assert.equal(slot,"outgoingRinging"); now = 3; // t=3s:')
  .replace('// t=60s:',`
  for (now = 4; now <= 60; now += 2) reconcile();
  assert.equal(gets,2);
  assert.equal(joins,1);
  const outcome = slot;
  slot = "ended"; now = 5; settle(1,1,"accepted"); reconcile();
  slot = "outgoingRinging"; generation++;
  settle(1,1,"accepted"); settle(2,2,"accepted");
  now = 60; settle(2,1,"accepted"); reconcile();
  assert.equal(joins,1); assert.equal(gets,2);
  slot = outcome;
  // t=60s:`));
assert.match(doc,/On 412, discard the baseline and queued repair immediately/);
assert.match(doc,/exact UTC window and saved revision/);
await run(source("quiet").split("// A shifts")[0]+`
let baseline = {...memory,revision:7};
function repair() {
  if (!baseline || baseline.revision !== revision ||
      JSON.stringify(baseline.confirmedUtc) !== JSON.stringify(window)) return null;
  return plan(baseline,1,window,60);
}
const pending = repair();
assert.equal(pending.action,"upload");
assert.equal(put(7,null),200); assert.equal(put(8,X),200);
assert.equal(put(baseline.revision,pending.quietHours),412);
baseline = null; assert.equal(repair(),null);
baseline = {...memory,revision:7}; assert.equal(repair(),null);
baseline = memory; assert.equal(repair(),null);
assert.equal(revision,9); assert.deepEqual(window,X);
console.log({revision,window,repair:"suppressed"});
`);
assert.match(doc,/HTTP 5xx.*Request an immediate coalesced GET/);
assert.match(doc,/Do not automatically resend accept/);
await run(source("accept").split("// Design lines")[0]+`
function resolve(intent, proof) {
  let gets=0, tokens=0;
  if (intent && status(failure)>=500 && status(failure)<600) {
    gets++;
    // Model projection on the same accepted row. No event or POST replay.
    if (after.state==="accepted" && proof===true) tokens++;
  }
  return [gets,tokens];
}
assert.deepEqual(resolve(true,true),[1,1]);
assert.deepEqual(resolve(true,false),[1,0]);
assert.deepEqual(resolve(true,undefined),[1,0]);
assert.deepEqual(resolve(false,true),[0,0]);
console.log("500 recovery and ownership guards passed");
`);

// Node 24 from repo root. Use R1's DB fixture, real GET and token handlers.
// Simulate caller polling after accept commit, before background provisioning.
import {readFileSync} from "node:fs";
const src = readFileSync(new URL("./s0-r1-astra-accept.mjs",import.meta.url),"utf8")
  .replace("accountId:3,tokenHash", "accountId:token==='9'?2:3,tokenHash")
  .replace("...common,...calls,", "...common,...calls,HttpError:class extends Error {constructor(status){super();this.status=status;}},")
  .split("const after =")[0];
await import("data:text/javascript;base64,"+Buffer.from(src+`
const caller = req(9);
const after = await app.read(caller);
assert.equal(after.state,"accepted");
const token = () => app.token({headers:caller.headers, params:{callId:1}},
  {header(){return this;},send(v){return v.token?200:0;}}).catch(e=>e.status);
const first = await token();
assert.equal(first,503);
Object.assign(row,{room_ready_at:now,room_provisioned_once:true});
const second = await token();
assert.equal(second,200);
console.log({callerGET:after.state,first,second});
`).toString("base64"));

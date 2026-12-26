// Ordinary first events handshake and graceful close. Pause only our own test at the end of the rate check.
import { buildApp, startServer } from "../../projects/yaarian/services/backend/src/app.ts";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.ts";
import { Revocations } from "../../projects/yaarian/services/backend/src/auth/revocations.ts";
import { RateLimiter } from "../../projects/yaarian/services/backend/src/limits.ts";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
const db = await isolatedDatabase();
const app = buildApp(db);
const entered = Promise.withResolvers<void>();
const resume = Promise.withResolvers<void>();
const initial = RateLimiter.prototype.check;
RateLimiter.prototype.check = async function (...args) {
  await initial.apply(this, args);
  if (args[0] === "events") { entered.resolve(); await resume.promise; }
};
let observed: Revocations | undefined;
const close = Revocations.prototype.close;
Revocations.prototype.close = async function () {
  await close.call(this);
  observed = this;
  console.log("subscriptions closed");
  resume.resolve();
};
const listen = Revocations.prototype.listen;
Revocations.prototype.listen = async function () {
  console.log("listen after close", observed === this);
  await listen.call(this);
};
try {
  const port = await startServer(app, 0);
  const made = await app.inject({method:"POST",url:"/v1/accounts",payload:{
    installId:crypto.randomUUID(),handle:"events_test",clientVersion:"2.0.0",acceptedTermsVersion:"2026-12-16",declaredAdult:true
  }});
  assert.equal(made.statusCode,201);
  const socket = new WebSocket("ws://127.0.0.1:"+port+"/v1/events",["yaarian.v1",made.json().sessionToken]);
  socket.onerror = () => {};
  socket.onopen = () => socket.close();
  await Promise.race([entered.promise,delay(5000).then(()=>{throw Error("events check did not run")})]);
  await app.close();
  await delay(200);
  console.log("leased after graceful app.close", db.pool.totalCount - db.pool.idleCount);
  assert.equal(db.pool.totalCount, db.pool.idleCount);
} finally {
  resume.resolve();
  await app.close();
  if (observed) await close.call(observed);
  console.log("leased after cleanup", db.pool.totalCount - db.pool.idleCount);
  await db.close();
}

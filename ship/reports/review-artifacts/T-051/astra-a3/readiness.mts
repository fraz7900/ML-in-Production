// Run from repository root with timeout 10s node data/astra-a3/readiness.mts
import { createReadiness } from "../../projects/yaarian/services/backend/src/ready.ts";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
const start = performance.now();
const elapsed = () => Math.round(performance.now() - start);
let dbAt = 0;
const ready = createReadiness({
  migrated: () => true,
  redis: async () => "PONG",
  postgres: async () => { await delay(900); dbAt = elapsed(); },
}, (ok) => console.log("transition", ok));
// A pause in this standalone test's event loop across the deadline. Both callbacks are due on resume.
setTimeout(() => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 600), 700);
const result = await ready();
console.log({dbAt, result, elapsed: elapsed()});
// A later caller inherits a failed round if its dependencies still have not settled.
let calls = 0;
const slow = createReadiness({
  migrated: () => true, redis: async () => "PONG",
  postgres: async () => { calls++; await delay(2300); }
}, (ok) => console.log("transition", ok));
const first = await slow();
await delay(1050);
const second = await slow();
console.log({first, second, calls});
assert.deepEqual([result, first, second], [false, false, false]);

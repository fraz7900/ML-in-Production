// Unit check of the order when an admitted events handshake finishes authentication during preClose.
import { Revocations } from "../../projects/yaarian/services/backend/src/auth/revocations.ts";
import { EventEmitter } from "node:events";
let leases = 0;
const pool = { async connect() {
  leases++;
  return Object.assign(new EventEmitter(), { async query() {}, release() { leases--; } });
} };
const subscriptions = new Revocations(pool as never);
await subscriptions.close();
await subscriptions.listen().catch(() => {});
console.log("outstanding leases after preClose and late listen:", leases);
await subscriptions.close();
console.log("outstanding leases after second close:", leases);

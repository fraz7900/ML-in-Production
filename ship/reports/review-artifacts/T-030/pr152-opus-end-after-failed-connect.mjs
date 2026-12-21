// PR #152 Opus round-1 probe (F-T-030-1631): the parkForeignWaiter cleanup path when one connect fails (pg 8.23.1).
// One client connects to the compose Postgres, the other to a closed port; then both end() as the PR's initial `stop` does.
// Run from projects/yaarian/services/backend (so `pg` resolves), with the stack up:
//   DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/yaarian node <this file>
// Observed at 6b8b0d9: "connect: fulfilled,rejected" then "end: fulfilled,fulfilled" (no hang).
import pg from "pg";

const good = process.env.DATABASE_URL ?? "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/yaarian"; // pragma: allowlist secret
const clients = [new pg.Client({ connectionString: good }), new pg.Client({ connectionString: "postgres://x:x@127.0.0.1:1/x" })];
const connections = await Promise.allSettled(clients.map(c => c.connect()));
console.log("connect:", connections.map(r => r.status).join(","));
const timer = setTimeout(() => { console.log("end: HUNG > 5 s"); process.exit(2); }, 5_000);
const ended = await Promise.allSettled(clients.map(c => c.end()));
clearTimeout(timer);
console.log("end:", ended.map(r => r.status).join(","));

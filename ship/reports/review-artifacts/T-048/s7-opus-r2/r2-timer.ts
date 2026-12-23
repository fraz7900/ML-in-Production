// Reviewer scratch (T-048 S7 round 2, Opus): the server's own timers while the database cannot be reached for 5 s and nobody
// sends a request. How many fixed lines appear besides the ones for the lost connections?
import { buildApp } from "./app.js";
import { Proxy, sleep, through } from "./opus-proxy.js";
import { isolatedDatabase } from "./test-db.js";

const db = await isolatedDatabase();
const direct = new URL(db.config.DATABASE_URL);
const proxy = new Proxy(direct.hostname, Number(direct.port || 5432));
await proxy.open();
const lines: string[] = [];
const app = buildApp({ config: { ...db.config, DATABASE_URL: through(db.config.DATABASE_URL, proxy.port, `t048s7r2t_${process.pid}`) },
  redisPrefix: db.redisPrefix, maintenance: true, log: (line) => lines.push(line.trim()) });
await app.ready();
await sleep(2500);
const count = () => lines.filter((line) => line === '{"error":"internal"}').length;
console.log("before the loss, fixed lines", count());
await proxy.refuse();
const cut = proxy.cutAll("fatal");
await sleep(5000);
const all = count();
await proxy.open();
await sleep(1500);
console.log(JSON.stringify({ connectionsLost: cut, fixedLinesIn5s: all, afterItIsBack: count() - all, others: [...new Set(lines)] }));
await app.close();
await proxy.close();
await db.close();
process.exit(0);

import pg from "../../projects/yaarian/node_modules/pg/lib/index.js";
import { runSmallCleanOnce, cleanExpiredErasureHashes } from "../../projects/yaarian/services/backend/src/auth/small-clean.js";
import { deleteExpiredInvitations } from "../../projects/yaarian/services/backend/src/auth/invitations.js";
const url = "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/postgres"; // pragma: allowlist secret
const pool = new pg.Pool({ connectionString: url, max: 1, connectionTimeoutMillis: 2500 });
const held = await pool.connect();
let t = performance.now();
await cleanExpiredErasureHashes(pool as never).catch(() => 0);
await deleteExpiredInvitations(pool as never, 500, 250, 1000).catch(() => 0);
console.log("before (both steps) ms", Math.round(performance.now() - t));
t = performance.now(); const w: string[] = [];
await runSmallCleanOnce(pool as never, (c: string) => w.push(c));
console.log("after ms", Math.round(performance.now() - t), w);
held.release(); await pool.end();

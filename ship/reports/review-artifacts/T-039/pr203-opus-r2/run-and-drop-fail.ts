// The run fails AND the database cannot be dropped (a client of the failed run still holds it). Real Postgres, real backend.
// Is the database that stays behind named? Usage: run-and-drop-fail.ts head|base
// Touches only the database that this script's own withBackend made (its name is read from this script's own new database).
import { Client } from "pg";

import { dropIsolatedDatabase, DB_NAME_RE } from "../../projects/yaarian/scripts/phone-test-cleanup.js";

const which = process.argv[2] === "base" ? "base" : "head";
const { withBackend } = which === "base"
  ? await import("./base/scripts/e2e-backend.js")
  : await import("../../projects/yaarian/scripts/e2e-backend.js");
const root = "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/"; // pragma: allowlist secret
const watcher = new Client({ connectionString: `${root}postgres` });
await watcher.connect();
const names = async () => new Set((await watcher.query("SELECT datname FROM pg_database")).rows.map((r) => r.datname as string));

const before = await names();
let own = "";
let holder: Client | undefined;
let error: unknown;
try {
  await withBackend(async (base: URL) => {
    // The database whose session belongs to the backend listening on this run's own port is not visible from outside,
    // so take the single new e2e database that appeared since the start; stop if there is more than one.
    const fresh = [...await names()].filter((n) => !before.has(n) && DB_NAME_RE.test(n));
    if (fresh.length !== 1) throw new Error(`ambiguous: ${fresh.length} new databases, port ${base.port}`);
    own = fresh[0]!;
    holder = new Client({ connectionString: root + own });
    holder.on("error", () => {});
    await holder.connect();
    throw new Error("scenario failed");
  });
} catch (e) { error = e; }

const text = [error, ...((error as AggregateError)?.errors ?? []), (error as Error)?.cause].map(String).join(" | ");
const left = own !== "" && (await names()).has(own);
console.log(JSON.stringify({ which, reported: text, databaseLeft: left, named: own !== "" && text.includes(own) }));
await holder?.end();
if (left) await dropIsolatedDatabase(own);
console.log("left after my own drop:", (await names()).has(own));
await watcher.end();
process.exitCode = left && !text.includes(own) ? 1 : 0;

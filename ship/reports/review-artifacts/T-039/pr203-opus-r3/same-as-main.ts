// Real backend and Postgres, no options: main and head side by side. Child environment, arguments, result, leftovers.
// Finds its own child only among the direct children of this process.
import { existsSync, readFileSync } from "node:fs";
import { Client } from "pg";
import { makeTree } from "./setup.mjs";

const baseDir = makeTree("base", [], "50b8f35e");
const versions = {
  main: (await import(`${baseDir}/scripts/e2e-backend.ts`)).withBackend,
  head: (await import("../../projects/yaarian/scripts/e2e-backend.js")).withBackend,
};
const watcher = new Client({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/postgres" }); // pragma: allowlist secret
await watcher.connect();
const mask = (s: string) => s.replace(/yaarian_e2e_[0-9a-f]{24}/g, "<DB>").replace(/^PORT=\d+$/, "PORT=<n>").replace(/\/\S*\/scripts\//, "<dir>/scripts/");

const seen: string[] = [];
for (const [name, withBackend] of Object.entries(versions)) {
  for (const fail of [false, true]) {
    const thrown = new Error("scenario failed");
    let env: string[] = []; let args: string[] = []; let pid = 0; let db = "";
    const outcome = await withBackend(async () => {
      const kids = readFileSync(`/proc/self/task/${process.pid}/children`, "utf8").trim().split(/\s+/).map(Number)
        .filter((k) => readFileSync(`/proc/${k}/cmdline`, "utf8").includes("e2e-server.ts"));
      if (kids.length !== 1) throw new Error(`children: ${kids.length}`);
      pid = kids[0]!;
      env = readFileSync(`/proc/${pid}/environ`, "utf8").split("\0").filter(Boolean);
      args = readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").filter(Boolean);
      db = env.find((e) => e.startsWith("REDIS_PREFIX="))!.slice(13);
      if (fail) throw thrown;
    }).then(() => "resolved", (e: unknown) => (e === thrown ? "same error object" : `other: ${String(e)}`));
    const dbLeft = (await watcher.query("SELECT 1 FROM pg_database WHERE datname = $1", [db])).rowCount === 1;
    const line = JSON.stringify({ fail, outcome, dbLeft, childAlive: existsSync(`/proc/${pid}`), env: env.map(mask).sort(), args: args.slice(1).map(mask) });
    console.log(name, line);
    seen.push(line);
  }
}
console.log("main and head the same:", seen[0] === seen[2] && seen[1] === seen[3]);
await watcher.end();

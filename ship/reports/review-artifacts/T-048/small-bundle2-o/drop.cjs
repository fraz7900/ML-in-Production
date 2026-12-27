// Drops only my own database, by its full name.
const path = require("node:path");
const { readFileSync } = require("node:fs");
const cwd = path.resolve(__dirname, "../../projects/yaarian/services/backend");
const { Client } = require(require.resolve("pg", { paths: [cwd] }));
const url = readFileSync(path.join(cwd, "src/config.ts"), "utf8").match(/database.default\("(postgresql:[^"]+)"/)[1];
if (new URL(url).hostname !== "127.0.0.1") throw new Error("not loopback");
const admin = new Client({ connectionString: new URL("/postgres", url).href });
(async () => {
  await admin.connect();
  await admin.query("DROP DATABASE IF EXISTS yaarian_smallb2o_test");
  const { rowCount } = await admin.query("SELECT 1 FROM pg_database WHERE datname = 'yaarian_smallb2o_test'");
  console.log(`yaarian_smallb2o_test left: ${rowCount}`);
  await admin.end();
})();

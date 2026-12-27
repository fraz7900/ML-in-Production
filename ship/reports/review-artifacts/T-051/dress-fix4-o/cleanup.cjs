// Drops this review's one database by its full name, and shows that none of its name is left.
const { readFileSync } = require("node:fs");
const { join, resolve } = require("node:path");

const root = resolve(__dirname, "../..");
const pg = require(require.resolve("pg", { paths: [join(root, "projects/yaarian/services/backend")] }));
const compose = readFileSync(join(root, "projects/yaarian/infra/docker-compose.yml"), "utf8");
const password = /POSTGRES_PASSWORD: (\S+)/.exec(compose)[1];

async function main() {
  const admin = new pg.Client({ connectionString: `postgresql://yaarian:${password}@127.0.0.1:5432/postgres` });
  await admin.connect();
  try {
    await admin.query("DROP DATABASE yaarian_dressfix4o_test");
    const { rows } = await admin.query("SELECT datname FROM pg_database WHERE datname LIKE 'yaarian\\_dressfix4o%'");
    console.log("databases left:", rows.map((row) => row.datname));
  } finally {
    await admin.end();
  }
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });

// Lists the keys in Redis 10 (deletes nothing) and drops this review's two databases by their full names.
const { readFileSync } = require("node:fs");
const { join, resolve } = require("node:path");

const root = resolve(__dirname, "../..");
const backend = join(root, "projects/yaarian/services/backend");
const pg = require(require.resolve("pg", { paths: [backend] }));
const Redis = require(require.resolve("ioredis", { paths: [backend] }));
const compose = readFileSync(join(root, "projects/yaarian/infra/docker-compose.yml"), "utf8");
const password = /POSTGRES_PASSWORD: (\S+)/.exec(compose)[1];

async function main() {
  const redis = new (Redis.default ?? Redis)("redis://127.0.0.1:6379/10");
  console.log("redis db 10 keys:", await redis.keys("*"));
  redis.disconnect();
  const admin = new pg.Client({ connectionString: `postgresql://yaarian:${password}@127.0.0.1:5432/postgres` });
  await admin.connect();
  await admin.query("DROP DATABASE yaarian_dressfixo_run");
  await admin.query("DROP DATABASE yaarian_dressfixo_test");
  const { rows } = await admin.query("SELECT datname FROM pg_database WHERE datname LIKE 'yaarian\\_dressfixo%'");
  console.log("databases left:", rows.map((row) => row.datname));
  await admin.end();
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });

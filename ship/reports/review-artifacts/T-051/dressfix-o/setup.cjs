// README "For the first outside test", steps 1 and 2: new empty database, and the printed block as a settings file.
// Own database, ports and Redis number replace the printed ones (allowed by the orchestrator).
const { randomBytes } = require("node:crypto");
const { readFileSync, writeFileSync } = require("node:fs");
const { join, resolve } = require("node:path");

const root = resolve(__dirname, "../..");
const backend = join(root, "projects/yaarian/services/backend");
const pg = require(require.resolve("pg", { paths: [backend] }));
const Redis = require(require.resolve("ioredis", { paths: [backend] }));
const DATABASE = "yaarian_dressfixo_run";
const compose = readFileSync(join(root, "projects/yaarian/infra/docker-compose.yml"), "utf8");
const password = /POSTGRES_PASSWORD: (\S+)/.exec(compose)[1];
const url = (name) => `postgresql://yaarian:${password}@127.0.0.1:5432/${name}`;

async function main() {
  const redis = new (Redis.default ?? Redis)("redis://127.0.0.1:6379/10");
  console.log("redis db 10 keys:", await redis.dbsize());
  redis.disconnect();

  const admin = new pg.Client({ connectionString: url("postgres") });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${DATABASE}`);
  await admin.end();
  const db = new pg.Client({ connectionString: url(DATABASE) });
  await db.connect();
  const { rows } = await db.query("SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public'");
  console.log("tables in the new database:", rows[0].n);
  await db.end();

  const readme = readFileSync(join(backend, "README.md"), "utf8");
  const block = /### For the first outside test[\s\S]*?```env\n([\s\S]*?)```/.exec(readme)[1];
  const random = () => randomBytes(24).toString("hex");
  const filled = block
    .replace(/^DATABASE_URL=.*$/m, `DATABASE_URL=${url(DATABASE)}`)
    .replace(/^REDIS_URL=.*$/m, "REDIS_URL=redis://127.0.0.1:6379/10")
    .replace("<any word>", "word")
    .replace(/<random, 32 characters or more>/g, random);
  if (/[<>]/.test(filled)) throw new Error("a placeholder is left");
  writeFileSync(join(__dirname, "server.env"), `${filled}PORT=26851\nLIVEKIT_WEBHOOK_PORT=26852\n`, { mode: 0o600 });
  console.log("settings:", filled.split("\n").map((line) => line.split("=")[0]).filter(Boolean).join(" "));
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });

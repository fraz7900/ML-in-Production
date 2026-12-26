import { createRequire } from "node:module";

const pg = createRequire(import.meta.url)("../../../projects/yaarian/node_modules/pg");
const ALLOWED = "yaarian_k3copus_test";
if (process.argv[2] !== ALLOWED) {
  console.error(`Refusing: only ${ALLOWED} is allowed`);
  process.exit(1);
}
const url = new URL(process.env.DATABASE_URL ?? "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/postgres");
url.pathname = "/postgres";
const client = new pg.Client({ connectionString: url.href });
await client.connect();
try {
  await client.query(`DROP DATABASE IF EXISTS ${ALLOWED} WITH (FORCE)`);
  const left = await client.query("SELECT count(*)::int AS n FROM pg_database WHERE datname = $1", [ALLOWED]);
  console.log(`Databases named ${ALLOWED} left: ${left.rows[0].n}`);
} finally {
  await client.end();
}

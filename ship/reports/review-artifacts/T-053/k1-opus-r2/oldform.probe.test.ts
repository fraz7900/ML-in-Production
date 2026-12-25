// Read only: which local databases and schemas hold the older form of 036 (used_at) or 037 (n as identity).
import { readConfig } from "../../projects/yaarian/services/backend/src/config.js";
import { createRequire } from "node:module";

const { Pool } = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url))("pg");

it("looks", async () => {
  const url = new URL(readConfig().DATABASE_URL);
  const ask = async (name: string, sql: string) => {
    url.pathname = `/${name}`;
    const pool = new Pool({ connectionString: url.href, max: 1 });
    try { return (await pool.query(sql)).rows; } finally { await pool.end(); }
  };
  const names = (await ask("postgres", "SELECT datname FROM pg_database WHERE datallowconn AND NOT datistemplate ORDER BY 1")).map((r: any) => r.datname);
  const seen = [];
  for (const name of names) {
    const rows = await ask(name, `SELECT table_schema AS s, table_name AS t, bool_or(column_name = 'used_at') AS used_at, bool_or(is_identity = 'YES') AS identity
      FROM information_schema.columns WHERE table_name IN ('invitations', 'staff_log') GROUP BY 1, 2`);
    for (const row of rows) seen.push({ db: name, ...row });
  }
  process.stdout.write(`OLDFORM databases ${names.length}; tables ${JSON.stringify(seen)}\n`);
});

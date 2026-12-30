// Small images from yaarian-backend:t051-h9a with one COPY of migrations, no network. Tags yaarian-backend:h6-rev10-o-<case>.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const TABLE = (name) => `CREATE TABLE ${name} (id int);\n`;
const IMAGES = {
  yes: { "048_rev_new.sql": `-- back: yes\n${TABLE("rev_new")}` },
  // Four seconds, as an index on a grown table may take. `fixed` is the corrected build of the same file.
  slow: { "048_rev_new.sql": `-- back: no: run the steps\n${TABLE("rev_new")}SELECT pg_sleep(4);\n` },
  fixed: { "048_rev_new.sql": `-- back: no: run the steps\n${TABLE("rev_new")}SELECT pg_sleep(0);\n` },
  // 048 is applied, 049 never is: never ready.
  "bad-yes": { "048_rev_new.sql": `-- back: yes\n${TABLE("rev_new")}`, "049_rev_bad.sql": "-- back: yes\nSELECT 1/0;\n" },
  "bad-no": { "048_rev_no.sql": `-- back: no: run the steps\n${TABLE("rev_no")}`, "049_rev_bad.sql": "-- back: yes\nSELECT 1/0;\n" },
};
await Promise.all(Object.entries(IMAGES).map(([name, files]) => {
  const dir = new URL(`images/${name}/`, import.meta.url);
  mkdirSync(new URL("migrations/", dir), { recursive: true });
  for (const [file, sql] of Object.entries(files)) writeFileSync(new URL(`migrations/${file}`, dir), sql, { mode: 0o644 });
  writeFileSync(new URL("Dockerfile", dir), "FROM yaarian-backend:t051-h9a\nCOPY migrations/ /app/services/backend/migrations/\n");
  return new Promise((resolve) => {
    const child = spawn("docker", ["build", "--pull=false", "--network", "none", "-t", `yaarian-backend:h6-rev10-o-${name}`, fileURLToPath(dir)]);
    let err = "";
    child.stderr.on("data", (c) => (err += c));
    child.on("close", (code) => { console.log(name, code, code ? err.slice(-600) : ""); resolve(); });
  });
}));

// Small images from yaarian-backend:t051-h9a with one COPY of migrations, no network. Tags yaarian-backend:h6-rev-o-<case>.
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const TABLE = (name) => `CREATE TABLE ${name} (id int);\n`;
const IMAGES = {
  yes: { "048_rev_yes.sql": `-- back: yes\n${TABLE("rev_yes")}` },
  // The migration takes four seconds, as an index on a grown table may.
  "slow-no": { "048_rev_slow.sql": `-- back: no: run the steps\n${TABLE("rev_slow")}SELECT pg_sleep(4);\n` },
  // 048 is applied, 049 never is: a version that is never ready and has changed the database.
  "bad-no": { "048_rev_no.sql": `-- back: no: run the steps\n${TABLE("rev_no")}`, "049_rev_bad.sql": "-- back: yes\nSELECT 1/0;\n" },
  "bad-yes": { "048_rev_yes.sql": `-- back: yes\n${TABLE("rev_yes")}`, "049_rev_bad.sql": "-- back: yes\nSELECT 1/0;\n" },
};
for (const [name, files] of Object.entries(IMAGES)) {
  const dir = new URL(`images/${name}/`, import.meta.url);
  mkdirSync(new URL("migrations/", dir), { recursive: true });
  for (const [file, sql] of Object.entries(files)) writeFileSync(new URL(`migrations/${file}`, dir), sql, { mode: 0o644 });
  writeFileSync(new URL("Dockerfile", dir), "FROM yaarian-backend:t051-h9a\nCOPY migrations/ /app/services/backend/migrations/\n");
  const built = spawnSync("docker", ["build", "--pull=false", "--network", "none", "-t", `yaarian-backend:h6-rev-o-${name}`,
    fileURLToPath(dir)], { encoding: "utf8" });
  console.log(name, built.status, built.status ? built.stderr.slice(-600) : "");
}

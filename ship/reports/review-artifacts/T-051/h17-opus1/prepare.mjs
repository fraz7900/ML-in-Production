// Two sets of my own (yaarian-set-rev14-o1 and -o2, database in memory) and the small test images. Settings get random
// values that are never printed. Usage: node prepare.mjs
import { randomBytes } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const SERVER = at("../../projects/yaarian/infra/server/");
const swap = (text, from, to) => { if (!text.includes(from)) throw new Error(`not found: ${from}`); return text.replace(from, () => to); };

for (const [name, port] of [["o1", 27580], ["o2", 27590]]) {
  const P = `yaarian-set-rev14-${name}`;
  mkdirSync(at(name), { recursive: true });
  let compose = swap(readFileSync(SERVER + "docker-compose.yml", "utf8"), "name: yaarian-server\n", `name: ${P}\n`);
  // What docker-compose.try.yml does: the database in memory, no volume.
  compose = swap(compose, "      - postgres_data:/var/lib/postgresql/data\n", "      - { type: tmpfs, target: /var/lib/postgresql/data }\n");
  compose = swap(compose, "\nvolumes:\n  postgres_data:\n", "\n");
  writeFileSync(at(`${name}/docker-compose.yml`), compose);
  copyFileSync(SERVER + "init-role.sql", at(`${name}/init-role.sql`));
  writeFileSync(at(`${name}/yaarian.sh`), swap(readFileSync(SERVER + "yaarian.sh", "utf8"), "project=yaarian-server\n", `project=${P}\n`));
  const secret = () => "onlyatry" + randomBytes(24).toString("hex");
  let env = swap(readFileSync(SERVER + "server.env.example", "utf8"), "yaarian-server:live", `${P}:live`);
  env = swap(env, "YAARIAN_PG_PORT=5432", `YAARIAN_PG_PORT=${port}`);
  env = swap(env, "YAARIAN_REDIS_PORT=6379", `YAARIAN_REDIS_PORT=${port + 1}`);
  env = swap(env, "\nPORT=3000", `\nPORT=${port + 2}`);
  env = swap(env, "LIVEKIT_WEBHOOK_PORT=3001", `LIVEKIT_WEBHOOK_PORT=${port + 3}`);
  env = env.split("\n").map((l) => (l.startsWith("#") ? l : l.replace(/<[^>]*>/, secret))).join("\n");
  writeFileSync(at(`${name}/server.env`), env, { mode: 0o600 });
  console.log(`${P}: made; settings left to fill: ${env.split("\n").filter((l) => !l.startsWith("#") && l.includes("<")).length}`);
}

const M = "app/services/backend/migrations/048_try.sql";
const BROKEN = { "usr/bin/sha256sum": "damaged\n" };
// b: another good version. y, yy: 048 with `no` (yy is a second build with the same file). dmg: the server works, its files
// cannot be read. dmgn: the same, and it brings 048 with `no`.
const NO = "-- back: no: ask first\nCREATE TABLE try_y (id int);\n";
const cases = {
  b: { "app/b.txt": "another version\n" },
  y: { [M]: NO },
  dmg: BROKEN,
  dmgn: { ...BROKEN, [M]: NO },
};
for (const [name, files] of Object.entries(cases)) {
  const dir = at(`images/${name}`);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(`${dir}/root/${file}`), { recursive: true });
    writeFileSync(`${dir}/root/${file}`, text);
  }
  writeFileSync(`${dir}/Dockerfile`, "FROM yaarian-backend:t051-h9a\nCOPY root/ /\n");
  const r = spawnSync("docker", ["build", "-q", "--network", "none", "--pull=false", "-t", `yaarian-backend:h17-rev-o-${name}`, dir], { encoding: "utf8" });
  console.log(name, r.status, r.stdout.trim(), r.status ? r.stderr.slice(-400) : "");
}

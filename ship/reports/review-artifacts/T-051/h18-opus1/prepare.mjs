// Two sets of my own (yaarian-small-rev-o1, -o2; database in memory) and small test images. Settings get random values that
// are never printed. After data/h17-review2/prepare.mjs. Usage: node prepare.mjs
import { randomBytes } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const SERVER = at("../../projects/yaarian/infra/server/");
const swap = (text, from, to) => { if (!text.includes(from)) throw new Error(`not found: ${from}`); return text.replace(from, () => to); };

for (const [name, port] of [["o1", 27870], ["o2", 27875]]) {
  const P = `yaarian-small-rev-${name}`;
  mkdirSync(at(name), { recursive: true });
  mkdirSync(at("lock"), { recursive: true });
  let compose = swap(readFileSync(SERVER + "docker-compose.yml", "utf8"), "name: yaarian-server\n", `name: ${P}\n`);
  compose = swap(compose, "      - postgres_data:/var/lib/postgresql/data\n", "      - { type: tmpfs, target: /var/lib/postgresql/data }\n");
  compose = swap(compose, "\nvolumes:\n  postgres_data:\n", "\n");
  writeFileSync(at(`${name}/docker-compose.yml`), compose);
  copyFileSync(SERVER + "init-role.sql", at(`${name}/init-role.sql`));
  let script = swap(readFileSync(SERVER + "yaarian.sh", "utf8"), "project=yaarian-server\n", `project=${P}\n`);
  script = swap(script, "lock_dir=/run/lock\n", `lock_dir=${at("lock")}\n`);
  writeFileSync(at(`${name}/yaarian.sh`), script);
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

const REVISION = "org.opencontainers.image.revision";
const BROKEN = "damaged\n";
// good: may come up. none, unknown: its commit is empty or the Dockerfile's default. dmg, dmg2: the server works, its files
// cannot be read. lone: damaged too, and lone-again takes its name away later (real.sh builds that one).
const cases = {
  good: [{ "app/good.txt": "good\n" }],
  none: [{ "app/none.txt": "none\n" }, ""],
  unknown: [{ "app/unknown.txt": "unknown\n" }, "unknown"],
  dmg: [{ "usr/bin/sha256sum": BROKEN }],
  dmg2: [{ "usr/bin/sha256sum": BROKEN, "app/two.txt": "two\n" }],
  lone: [{ "usr/bin/sha256sum": BROKEN, "app/lone.txt": "lone\n" }],
  "lone-again": [{ "app/lone.txt": "built again, good\n" }],
};
for (const [name, [files, label]] of Object.entries(cases)) {
  const dir = at(`images/${name}`);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(`${dir}/root/${file}`), { recursive: true });
    writeFileSync(`${dir}/root/${file}`, text);
  }
  const labelled = label === undefined ? "" : `LABEL ${REVISION}="${label}"\n`;
  writeFileSync(`${dir}/Dockerfile`, `FROM yaarian-backend:t051-h9a\nCOPY root/ /\n${labelled}`);
  if (name === "lone-again") continue;
  const r = spawnSync("docker", ["build", "-q", "--network", "none", "--pull=false", "-t", `yaarian-backend:h18-rev-o-${name}`, dir], { encoding: "utf8" });
  console.log(name, r.status, r.stdout.trim(), r.status ? r.stderr.slice(-400) : "");
}

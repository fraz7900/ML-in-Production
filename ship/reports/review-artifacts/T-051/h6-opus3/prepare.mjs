// Makes set/ (a copy of infra/server with my project name and the database in memory), its settings file with random
// values that are never printed, and the small test images. Usage: node prepare.mjs set | images
import { randomBytes } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const SERVER = at("../../projects/yaarian/infra/server/");
const P = "yaarian-set-rev12-o";
const BASE = "yaarian-backend:t051-h9a";
mkdirSync(at("set"), { recursive: true });

if (process.argv[2] === "set") {
  const swap = (text, from, to) => { if (!text.includes(from)) throw new Error(`not found: ${from}`); return text.replace(from, to); };
  let compose = readFileSync(SERVER + "docker-compose.yml", "utf8");
  compose = swap(compose, "name: yaarian-server\n", `name: ${P}\n`);
  // What docker-compose.try.yml does: the database in memory, no volume.
  compose = swap(compose, "      - postgres_data:/var/lib/postgresql/data\n", "      - { type: tmpfs, target: /var/lib/postgresql/data }\n");
  compose = swap(compose, "\nvolumes:\n  postgres_data:\n", "\n");
  writeFileSync(at("set/docker-compose.yml"), compose);
  copyFileSync(SERVER + "init-role.sql", at("set/init-role.sql"));
  writeFileSync(at("set/yaarian.sh"), swap(readFileSync(SERVER + "yaarian.sh", "utf8"), "project=yaarian-server\n", `project=${P}\n`));
  const secret = () => "onlyatry" + randomBytes(24).toString("hex");
  let env = readFileSync(SERVER + "server.env.example", "utf8").replace("yaarian-server:live", `${P}:live`)
    .replace("YAARIAN_PG_PORT=5432", "YAARIAN_PG_PORT=57540").replace("YAARIAN_REDIS_PORT=6379", "YAARIAN_REDIS_PORT=57541")
    .replace("\nPORT=3000", "\nPORT=57542").replace("LIVEKIT_WEBHOOK_PORT=3001", "LIVEKIT_WEBHOOK_PORT=57543");
  env = env.split("\n").map((l) => (l.startsWith("#") ? l : l.replace(/<[^>]*>/, secret))).join("\n");
  writeFileSync(at("set/server.env"), env, { mode: 0o600 });
  console.log("set made; settings left to fill:", env.split("\n").filter((l) => !l.startsWith("#") && l.includes("<")).length);
}

if (process.argv[2] === "images") {
  const M = "/app/services/backend/migrations/";
  // name: file inside the image, its text
  const cases = {
    b: ["/app/b.txt", "another version\n"],
    y: [M + "048_try.sql", "-- back: yes\nCREATE TABLE try_y (id int);\n"],
    n: [M + "048_try.sql", "-- back: no: ask the author\nCREATE TABLE try_y (id int);\n"],
    w: [M + "049_other.sql", "-- back: yes\nCREATE TABLE try_w (id int);\n"],
    d: ["/app/services/backend/dist/index.js", "setTimeout(() => process.exit(1), 1500);\n"],
    hang: ["/app/services/backend/dist/index.js", "setInterval(() => {}, 1000); process.on('SIGTERM', () => process.exit(0));\n"],
    u: [M + "048_BAD.sql", "-- back: yes\n"],
  };
  for (const [name, [target, text]] of Object.entries(cases)) {
    const dir = at(`images/${name}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(`${dir}/file`, text);
    writeFileSync(`${dir}/Dockerfile`, `FROM ${BASE}\nCOPY file ${target}\n`);
    const r = spawnSync("docker", ["build", "-q", "--network", "none", "--pull=false", "-t", `yaarian-backend:h6-rev12-o-${name}`, dir],
      { encoding: "utf8" });
    console.log(name, r.status, r.stdout.trim(), r.status ? r.stderr.slice(-400) : "");
  }
}

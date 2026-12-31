// The settings files and the changed copies for my own set (yaarian-guide-rev-o, database in memory) and my own door.
// The folder `yaarian/` beside this file stands for the guide's ~/yaarian/. No value is printed. Usage: node prepare.mjs
import { randomBytes } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const SERVER = at("../../projects/yaarian/infra/server/");
const P = "yaarian-guide-rev-o";
const swap = (text, from, to) => {
  if (!text.includes(from)) throw new Error(`not found: ${from}`);
  return text.replace(from, () => to);
};
const put = (path, text, mode = 0o644) => {
  mkdirSync(dirname(at(path)), { recursive: true });
  writeFileSync(at(path), text, { mode });
};

// The version command with my project name, beside a compose file with the database in memory.
let compose = swap(readFileSync(`${SERVER}docker-compose.yml`, "utf8"), "name: yaarian-server\n", `name: ${P}\n`);
compose = swap(compose, "      - postgres_data:/var/lib/postgresql/data\n", "      - { type: tmpfs, target: /var/lib/postgresql/data }\n");
compose = swap(compose, "\nvolumes:\n  postgres_data:\n", "\n");
put("set/docker-compose.yml", compose);
copyFileSync(`${SERVER}init-role.sql`, at("set/init-role.sql"));
put("set/yaarian.sh", swap(readFileSync(`${SERVER}yaarian.sh`, "utf8"), "project=yaarian-server\n", `project=${P}\n`));

const secret = () => `onlyatry${randomBytes(24).toString("hex")}`;
let env = readFileSync(`${SERVER}server.env.example`, "utf8");
for (const [from, to] of [["yaarian-server:live", `${P}:live`], ["YAARIAN_PG_PORT=5432", "YAARIAN_PG_PORT=27700"],
  ["YAARIAN_REDIS_PORT=6379", "YAARIAN_REDIS_PORT=27701"], ["\nPORT=3000", "\nPORT=27702"],
  ["LIVEKIT_WEBHOOK_PORT=3001", "LIVEKIT_WEBHOOK_PORT=27703"]]) env = swap(env, from, to);
env = env.split("\n").map((line) => (line.startsWith("#") ? line : line.replace(/<[^>]*>/, secret))).join("\n");
put("yaarian/server.env", env, 0o600);

let door = readFileSync(`${SERVER}front-door/door.env.example`, "utf8");
for (const [from, to] of [["DOOR_DOMAIN=<name>", "DOOR_DOMAIN=door-rev-o.test"], ["DOOR_SERVER_PORT=3000", "DOOR_SERVER_PORT=27702"],
  ["DOOR_BIND=0.0.0.0", "DOOR_BIND=127.0.0.1"], ["DOOR_HTTP_PORT=80", "DOOR_HTTP_PORT=27704"],
  ["DOOR_HTTPS_PORT=443", "DOOR_HTTPS_PORT=27705"], ["\nDOOR_TLS=", "\nDOOR_TLS=tls internal"]]) door = swap(door, from, to);
put("yaarian/door.env", door, 0o600);
// The certificates in memory, as scripts/try-front-door.ts does it: no volume.
put("set/door-memory.yml", `services:
  door:
    volumes: !override
      - ${SERVER}front-door/Caddyfile:/etc/caddy/Caddyfile:ro
      - type: tmpfs
        target: /data
volumes: !reset {}
`);

put("yaarian/look.env", `YAARIAN_LOOK_WELL_URL=http://127.0.0.1:27706/well
YAARIAN_LOOK_URGENT_URL=http://127.0.0.1:27706/urgent
YAARIAN_LOOK_ERASING_URL=http://127.0.0.1:27706/erasing
YAARIAN_LOOK_PROJECT=${P}
YAARIAN_LOOK_PORT=27702
`, 0o600);

// The image: the newest dist over t051-h9a.
put("image/Dockerfile", "FROM yaarian-backend:t051-h9a\nCOPY dist/ /app/services/backend/dist/\n");
console.log("made; placeholders left:", env.split("\n").filter((line) => !line.startsWith("#") && line.includes("<")).length);

// Makes set1/, set2/ and set3/: the real set with a project name and four ports of its own each. The settings hold only made-up words.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const here = new URL("./", import.meta.url);
const yaarian = new URL("../../projects/yaarian/", here);
const read = (path) => readFileSync(new URL(path, yaarian), "utf8");
const swap = (text, from, to) => {
  if (text.split(from).length !== 2) throw new Error(`not exactly once: ${from}`);
  return text.replace(from, () => to);
};
const compose = '-f "$dir/docker-compose.yml"';

for (const [k, set] of ["1", "2", "3"].entries()) {
  const project = `yaarian-set-rev10-o-h6-${set}`;
  const dir = `set${set}/`;
  const port = (i) => String(57500 + 4 * k + i);
  mkdirSync(new URL(`${dir}a b/`, here), { recursive: true });
  for (const file of ["docker-compose.yml", "docker-compose.try.yml", "init-role.sql"]) {
    writeFileSync(new URL(dir + file, here), read(`infra/server/${file}`), { mode: 0o644 });
  }
  let script = swap(read("infra/server/yaarian.sh"), "project=yaarian-server\n", `project=${project}\n`);
  script = swap(script, compose, `${compose} -f "$dir/docker-compose.try.yml"`);
  writeFileSync(new URL(`${dir}yaarian.sh`, here), script, { mode: 0o755 });
  let env = read("infra/server/server.env.example");
  env = swap(env, "yaarian-server:live", `${project}:live`);
  env = swap(env, "PG_PORT=5432", `PG_PORT=${port(0)}`);
  env = swap(env, "REDIS_PORT=6379", `REDIS_PORT=${port(1)}`);
  env = swap(env, "\nPORT=3000", `\nPORT=${port(2)}`);
  env = swap(env, "WEBHOOK_PORT=3001", `WEBHOOK_PORT=${port(3)}`);
  let n = 0;
  env = env.replace(/=<[^>]*>/g, () => `=${`onlyatry${n++}`.repeat(5)}`);
  writeFileSync(new URL(`${dir}server.env`, here), env, { mode: 0o600 });
  writeFileSync(new URL(`${dir}a b/my env`, here), env, { mode: 0o600 });
  writeFileSync(new URL(`${dir}short.env`, here), env.replace(/^YAARIAN_DB_PASSWORD=.*\n/m, ""), { mode: 0o600 });
}
console.log("made three sets");

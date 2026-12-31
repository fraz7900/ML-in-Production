// The guide's hidden prompt, `server exec postgres psql -U postgres -c '\password yaarian_server'`, in a real terminal.
// Types the file's YAARIAN_DB_PASSWORD twice, as the guide says; says whether the prompt showed it. Never prints it.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const value = /^YAARIAN_DB_PASSWORD=(.*)$/m.exec(readFileSync(at("yaarian/server.env"), "utf8"))[1];
const command = `env -i PATH="$PATH" HOME="$HOME" YAARIAN_SERVER_ENV='${at("yaarian/server.env")}' docker compose -p yaarian-guide-rev-o `
  + `--env-file '${at("yaarian/server.env")}' -f '${at("set/docker-compose.yml")}' exec postgres psql -U postgres -c '\\password yaarian_server'`;
const child = spawn("script", ["-qec", command, "/dev/null"], { env: { PATH: process.env.PATH, HOME: process.env.HOME, TERM: "xterm" } });
let out = "", asked = 0;
setTimeout(() => child.kill("SIGKILL"), 15_000).unref();
child.stdout.on("data", (chunk) => {
  out += chunk;
  const prompts = out.split(/: ?$|: (?=\r?\n)/m).length - 1;
  if (prompts > asked && asked < 2) { asked += 1; child.stdin.write(`${value}\r`); }
});
child.on("close", (code) => {
  console.log(out.includes(value) ? "THE PROMPT SHOWED THE PASSWORD" : out.replace(/\r/g, "").trim());
  console.log(`prompts answered ${asked}; exit ${code}`);
});

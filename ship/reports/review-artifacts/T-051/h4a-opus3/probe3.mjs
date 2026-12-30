// Round 3 review of T-051 H4a: watches the real command, or makes `docker events` fail. No file of the slice is changed.
// From projects/yaarian, under the lock:
//   PROBE=<mode> node --import tsx --import ../../data/h4a-review3/probe3.mjs scripts/try-server-logs.ts yaarian-backend:t051-h9a
// observe     changes nothing: how long each message took, and what is left of the trigger after it was dropped
// eventsfail  first hold: no process id is given, so held() throws with the trigger in place;
//             "backend stopped": docker cannot answer `events` (it prints an error, exit 1), the stop reaches Docker
//             3 s late, and until then the /health replies are lost
// eventsslow  each `docker events` takes 2 s longer
import childProcess, { spawnSync } from "node:child_process";
import http from "node:http";
import { syncBuiltinESMExports } from "node:module";

const mode = process.env.PROBE;
const STOP_LATE_S = 3;
const say = (what) => console.log(`[probe] ${what}`);

let messages = 0;
let holds = 0;
let losing = false;
let project = "";
const request = http.request;
http.request = (options, ...rest) => {
  const made = request(options, ...rest);
  if (options.method === "POST" && options.path?.endsWith("/messages")) {
    messages += 1;
    const [mine, sent] = [messages, Date.now()];
    made.on("response", (response) => say(`message ${mine} (after hold ${holds}): ${response.statusCode} after ${Date.now() - sent} ms`));
    made.on("error", () => say(`message ${mine} (after hold ${holds}): no answer after ${Date.now() - sent} ms`));
  }
  if (losing && options.path === "/health") {
    // The same question, asked beside it: what the server really answers now.
    request({ host: "127.0.0.1", port: options.port, path: "/health", agent: false }, (response) => {
      response.resume();
      say(`one /health reply lost; the server itself answers ${response.statusCode}`);
    }).on("error", () => say("one /health reply lost; the server does not answer")).end();
    made.destroy();
  }
  return made;
};

const leftOfTrigger = (when) => {
  const { stdout } = spawnSync("docker", ["exec", `${project}-postgres-1`, "psql", "-X", "-A", "-t", "-U", "postgres", "-d", "yaarian", "-c",
    "SELECT (SELECT count(*) FROM pg_trigger WHERE tgname = 'hold') || ' trigger, ' || (SELECT count(*) FROM pg_proc WHERE proname = 'hold') || ' function'"],
  { encoding: "utf8" });
  say(`${when}: ${stdout.trim()}`);
};

const spawn = childProcess.spawn;
childProcess.spawn = (command, args, options) => {
  let [bin, given] = [command, args];
  if (args[0] === "compose" && args[1] === "-p") project = args[2];
  if (command === "docker" && args[0] === "events") {
    if (mode === "eventsfail") given = ["-H", "unix:///nonexistent/docker.sock", ...args];
    if (mode === "eventsslow") [bin, given] = ["sh", ["-c", "sleep 2; exec docker \"$@\"", "sh", ...args]];
  }
  const stop = args.at(-2) === "stop" && args.at(-1) === "backend";
  if (stop && mode === "eventsfail") {
    [bin, given] = ["sh", ["-c", `sleep ${STOP_LATE_S}; exec docker "$@"`, "sh", ...args]];
    losing = true;
    setTimeout(() => { losing = false; say("only now is Docker asked to stop the backend"); }, STOP_LATE_S * 1_000);
  }
  const child = spawn(bin, given, options);
  if (command === "docker" && args[0] === "events") {
    let seen = "";
    child.stdout.on("data", (chunk) => { seen += chunk; });
    child.stderr.on("data", (chunk) => { seen += chunk; });
    child.on("close", (code) => say(`docker events: exit ${code}, ${seen.trim() === "" ? "nothing" : seen.trim().slice(0, 90)}`));
  }
  if (!args.at(-1)?.startsWith?.("psql")) return child;
  const end = child.stdin.end.bind(child.stdin);
  child.stdin.end = (sql, ...rest) => {
    if (sql?.includes("LOCK TABLE messages") || sql?.includes("CREATE TRIGGER hold")) holds += 1;
    if (sql?.includes("DROP TRIGGER hold")) child.on("close", () => leftOfTrigger("after the drop"));
    // The first hold: Postgres is asked something that has no answer, as if the waiting message were never seen.
    if (mode === "eventsfail" && holds === 1 && sql?.includes("SELECT pid FROM pg_stat_activity")) {
      child.on("close", () => { if (messages > 0) leftOfTrigger("first hold, no process id given"); });
      return end("SELECT 1 WHERE false;\n", ...rest);
    }
    return end(sql, ...rest);
  };
  return child;
};
syncBuiltinESMExports();

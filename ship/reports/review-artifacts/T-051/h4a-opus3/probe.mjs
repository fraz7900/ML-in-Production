// Round 2 review of T-051 H4a: changes what the real command meets, without a change in its files.
// From projects/yaarian:
//   PROBE=<mode> node --import tsx --import ../../data/h4a-review2/probe.mjs scripts/try-server-logs.ts yaarian-backend:t051-h9a
// late      every held message has its reply before the command (the process id is given 13 s late), and the WebSockets
//           of the two outages are closed as soon as they are open
// limit     the reply is still open when the command is asked for, but the server's own limit of 12 s ends the message
//           before the command reaches Postgres (a slow docker)
// stopheld  a stop right after the last docker command before a message is held (Opus' number 8 of round 1)
// stopstop  a stop while the fourth held message is being looked for, just before "backend stopped" starts its stop
import childProcess from "node:child_process";
import http from "node:http";
import { syncBuiltinESMExports } from "node:module";

const mode = process.env.PROBE;
const PID_LATE_MS = { late: 13_000, limit: 8_500 }[mode] ?? 0;
const COMMAND_SLOW_S = mode === "limit" ? 4 : 0;
const say = (what) => console.log(`[probe] ${what}`);

let messageSent = 0;
let messageEnded = 0;
const request = http.request;
http.request = (options, ...rest) => {
  const made = request(options, ...rest);
  if (options.method === "POST" && options.path?.endsWith("/messages")) {
    messageSent = Date.now();
    messageEnded = 0;
    made.on("response", () => { messageEnded = Date.now(); });
  }
  return made;
};

if (mode === "late") {
  let made = 0;
  const Before = globalThis.WebSocket;
  globalThis.WebSocket = class extends Before {
    constructor(...args) {
      super(...args);
      made += 1;
      // 1 is the pair of "all well"; 2 the next pair's; 3 and 4 the ones opened anew before the two outages.
      if (made >= 2 && made <= 4) this.addEventListener("open", () => this.close());
    }
  };
}

let scripts = 0;
let held = 0;
let stopped = false;
const stop = (why) => {
  if (stopped) return;
  stopped = true;
  say(`SIGTERM ${why}`);
  process.emit("SIGTERM");
};
const commandSoon = (what) => setTimeout(() => {
  say(`${what}: message sent ${Date.now() - messageSent} ms ago, reply `
    + (messageEnded ? `came ${Date.now() - messageEnded} ms before the command` : "still open"));
}, COMMAND_SLOW_S * 1_000);

const spawn = childProcess.spawn;
childProcess.spawn = (command, args, options) => {
  let [bin, given] = [command, args];
  if (COMMAND_SLOW_S && args.at(-1)?.startsWith("kill -9 ")) {
    given = [...args.slice(0, -1), `sleep ${COMMAND_SLOW_S}; ${args.at(-1)}`];
    commandSoon("kill -9");
  }
  if (COMMAND_SLOW_S && command === "docker" && args[0] === "kill") {
    [bin, given] = ["sh", ["-c", `sleep ${COMMAND_SLOW_S}; exec docker kill ${args[1]}`]];
    commandSoon("docker kill");
  }
  const child = spawn(bin, given, options);
  if (command === "script" && args[0] !== "--version") {
    scripts += 1;
    // Nine codes: three pairs of three. The ninth is the last docker command before "Postgres killed" holds a message.
    // The stop comes once the code is on the screen: the code is still read, and the next docker command is refused.
    if (mode === "stopheld" && scripts === 9) {
      let seen = "";
      child.stdout.on("data", (chunk) => {
        seen += chunk;
        if (/Invitation code \(valid \d+ days\):\s*[0-9A-Z -]{16,}/.test(seen)) stop("with the ninth invitation code shown");
      });
    }
  }
  if (!args.at(-1)?.startsWith?.("psql")) return child;
  const end = child.stdin.end.bind(child.stdin);
  child.stdin.end = (sql, ...rest) => {
    // Round 3: the first hold is a trigger now; it counts too, so that the numbers stay the same.
    if (sql?.includes("LOCK TABLE messages") || sql?.includes("CREATE TRIGGER hold")) held += 1;
    if (COMMAND_SLOW_S && sql?.includes("pg_cancel_backend")) {
      commandSoon("pg_cancel_backend");
      setTimeout(() => end(sql, ...rest), COMMAND_SLOW_S * 1_000);
      return child.stdin;
    }
    if (sql?.includes("SELECT pid FROM pg_stat_activity")) {
      let seen = "";
      child.stdout.on("data", (chunk) => {
        seen += chunk;
        if (mode === "stopstop" && held === 4 && /\d/.test(seen)) stop("with the process id of the fourth message seen");
      });
      if (PID_LATE_MS) {
        const emit = child.emit;
        child.emit = function (event, ...values) {
          if (event !== "close" || !/^\d+$/.test(seen.trim())) return emit.call(this, event, ...values);
          setTimeout(() => {
            say(`held message ${held}: its reply ${messageEnded ? "had come" : "was open"} when the process id was given`);
            emit.call(this, event, ...values);
          }, PID_LATE_MS);
          return true;
        };
      }
    }
    return end(sql, ...rest);
  };
  return child;
};
syncBuiltinESMExports();

// In memory only. FAULT names a planted product fault in app.ts (or none); FILE=old takes upgrade.test.ts as it was at faa74ed4;
// STALL=1 holds the process up for 400 ms right after a client was told to connect, once for each group of clients.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const { FAULT = "none", FILE = "new", STALL } = process.env;
const repo = fileURLToPath(new URL("../../", import.meta.url));
const OLD = "faa74ed440f68e16ea6e5947b8979b98abc948d1:projects/yaarian/services/backend/src/upgrade.test.ts";
const say = (word) => `process.stderr.write("fault_ran=${word}\\n");`;

const FAULTS = {
  none: [],
  // An idle kept-alive connection is cut 100 ms after its answer.
  short_keepalive: [["    requestTimeout: REQUEST_TIMEOUT_MS,\n",
    "    requestTimeout: REQUEST_TIMEOUT_MS,\n    keepAliveTimeout: 100,\n"],
  ["http: { headersTimeout", "http: { keepAliveTimeoutBuffer: 0, headersTimeout"],
  ['  app.server.on("request", owe);', `  app.server.on("request", owe);\n  app.server.once("request", () => { ${say("short_keepalive")} });`]],
  // A timer left behind by an answered request cuts its connection 500 ms later, whatever the connection does by then.
  left_timer: [["response.once(\"close\", () => { if (latest.get(socket) === response) latest.delete(socket); });",
    `response.once("close", () => { if (latest.get(socket) === response) latest.delete(socket);
      setTimeout(() => { ${say("left_timer")} socket.destroy(); }, 500).unref(); });`]],
  // A refused upgrade gets its answer 1.5 s late.
  slow_refusal: [["    return routing.call(this, request, response);\n  } as typeof app.routing;",
    `    if (request.headers.upgrade !== undefined) { ${say("slow_refusal")} setTimeout(() => routing.call(this, request, response), 1_500); return; }
    return routing.call(this, request, response);\n  } as typeof app.routing;`]],
  // An upgrade behind an unanswered request is not closed at once.
  no_cut_behind: [["    if (latest.get(socket)?.writableFinished === false) socket.destroy();",
    `    if (latest.get(socket)?.writableFinished === false) { ${say("no_cut_behind")} }`]],
};

function replaceOnce(source, from, to) {
  if (source.split(from).length !== 2) throw new Error(`not found exactly once: ${from}`);
  return source.replace(from, () => to);
}

export default {
  test: { testTimeout: 15_000, hookTimeout: 15_000 },
  plugins: [{
    name: "dressfix2-o",
    enforce: "pre",
    transform(source, id) {
      if (id.endsWith("/src/app.ts")) {
        process.stderr.write(`fault_loaded=${FAULT}\n`);
        return FAULTS[FAULT].reduce((text, [from, to]) => replaceOnce(text, from, to), source);
      }
      if (!id.endsWith("/src/upgrade.test.ts")) return;
      const text = FILE === "old" ? execFileSync("git", ["show", OLD], { cwd: repo, encoding: "utf8" }) : source;
      process.stderr.write(`file_loaded=${FILE} letGo_counts=${text.includes("acceptedConnections")} stall=${STALL ?? "0"}\n`);
      if (!STALL) return text;
      return replaceOnce(text, "    clients.push(socket);\n", `    clients.push(socket);
    if (!stallWaiting) {
      stallWaiting = true;
      process.nextTick(() => { const from = performance.now(); while (performance.now() - from < 400) { /* held up */ } stallWaiting = false; });
    }\n`).replace("  const clients: Socket[] = [];\n", () => "  const clients: Socket[] = [];\n  let stallWaiting = false;\n");
    },
  }],
};

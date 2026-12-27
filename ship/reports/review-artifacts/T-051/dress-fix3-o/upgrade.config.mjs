// In memory only. FAULT = a planted product fault in src/app.ts; FILE = old: upgrade.test.ts as at fcb7337f.
// short_keepalive and left_timer are those of round 1 (dress-fix2-o/faults.config.mjs); late: every reply LATE ms late.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const { FAULT = "none", FILE = "new", LATE = "400" } = process.env;
const here = fileURLToPath(new URL(".", import.meta.url));
const say = (word) => `process.stderr.write("fault_ran=${word}\\n");`;
const FAULTS = {
  none: [],
  short_keepalive: [["    requestTimeout: REQUEST_TIMEOUT_MS,\n", "    requestTimeout: REQUEST_TIMEOUT_MS,\n    keepAliveTimeout: 100,\n"],
    ["http: { headersTimeout", "http: { keepAliveTimeoutBuffer: 0, headersTimeout"],
    ['  app.server.on("request", owe);', `  app.server.on("request", owe);\n  app.server.once("request", () => { ${say("short_keepalive")} });`]],
  left_timer: [["response.once(\"close\", () => { if (latest.get(socket) === response) latest.delete(socket); });",
    `response.once("close", () => { if (latest.get(socket) === response) latest.delete(socket);
      setTimeout(() => { ${say("left_timer")} socket.destroy(); }, 500).unref(); });`]],
  // The same for every request, an ordinary one too (`late` meets upgrades only).
  late_all: [["  limitConnections(app, options.upgradeLimitMs ?? UPGRADE_LIMIT_MS);",
    `  limitConnections(app, options.upgradeLimitMs ?? UPGRADE_LIMIT_MS);
  app.addHook("onRequest", async () => { ${say("late_all")} await new Promise((done) => setTimeout(done, ${Number(LATE)})); });`]],
  late: [["    return routing.call(this, request, response);\n  } as typeof app.routing;",
    `    ${say("late")} setTimeout(() => routing.call(this, request, response), ${Number(LATE)});\n  } as typeof app.routing;`]],
};
const swap = (source, from, to) => {
  if (source.split(from).length !== 2) throw new Error(`source drift: ${from}`);
  return source.replace(from, () => to);
};

export default {
  test: { testTimeout: 15_000, hookTimeout: 15_000 },
  plugins: [{
    name: "dressfix3-o-upgrade", enforce: "pre",
    transform(source, id) {
      if (id.endsWith("/src/app.ts")) {
        process.stderr.write(`fault_loaded=${FAULT}\n`);
        return FAULTS[FAULT].reduce((text, [from, to]) => swap(text, from, to), source);
      }
      if (!id.endsWith("/src/upgrade.test.ts")) return;
      process.stderr.write(`file_loaded=upgrade:${FILE}\n`);
      return FILE === "old" ? readFileSync(`${here}old/upgrade-old.test.ts`, "utf8") : undefined;
    },
  }],
};

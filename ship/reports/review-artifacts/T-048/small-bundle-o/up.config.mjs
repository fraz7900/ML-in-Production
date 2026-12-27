// Review only (small bundle, O). In memory. FILE = new | advice | a commit; LIMIT = planted limit; AT = where 600 ms of stand-still falls.
import { readFileSync } from "node:fs";
import path from "node:path";
const { FILE = "new", LIMIT = "", AT = "" } = process.env;
const here = import.meta.dirname;
const swap = (source, from, to) => {
  if (source.split(from).length !== 2) throw new Error(`source drift: ${from}`);
  return source.replace(from, () => to);
};
const say = (expression) => `process.stderr.write(${expression} + "\\n");`;
const still = `Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 600); ${say(`"STALLED ${AT}"`)}`;
const STUCK = `    client(await startServer(app, 0), upgradeRequest("/v1/test-stuck"), false);`;
const STAMP = `    app.server.once("upgrade", () => { upgradedAt = performance.now(); });`;
const CHECK = `    expect(performance.now() - upgradedAt).toBeGreaterThan(TEST_UPGRADE_LIMIT_MS - 500);`;
const ARM = "socket.setTimeout?.(upgradeLimitMs, () => socket.destroy());";

function test(source) {
  let text = FILE === "new" || FILE === "advice" ? source : readFileSync(path.join(here, `upgrade-${FILE}.txt`), "utf8");
  if (FILE === "advice") {
    // A timer of the test, armed in the same event as the server's: both count from the same clock of the event loop.
    text = swap(text, STAMP, `    let due = false;
    app.server.once("upgrade", () => { upgradedAt = performance.now(); setTimeout(() => { due = true; }, TEST_UPGRADE_LIMIT_MS - 500); });`);
    text = swap(text, CHECK, "    expect(due).toBe(true);");
  }
  // How long the server really held it, and how old the loop's clock was at the upgrade.
  const watch = `    app.server.prependOnceListener("upgrade", (_r, socket) => { const from = performance.now();
      socket.once("close", () => { ${say('"LIVED " + Math.round(performance.now() - from)')} }); });\n`;
  const put = {
    "": "",
    // In the turn of the loop that reads the request, just before the server arms its limit.
    tick: `    app.server.prependOnceListener("upgrade", () => { ${still} });\n`,
    // In the server's acceptance (Astra's gap).
    gap: `    app.server.once("connection", () => { ${still} });\n`,
    // In another connection's data event, which the same poll of the loop delivers just before the request.
    neighbour: "",
    lost: "",
  };
  if (AT === "neighbour") {
    return swap(text, STUCK, `${watch}    const port0 = await startServer(app, 0);
    const { createServer } = await import("node:net");
    const other = createServer((socket) => socket.once("data", () => { ${still} }));
    await new Promise((resolve) => other.listen(0, "127.0.0.1", () => resolve(undefined)));
    const beside = connect({ port: (other.address() as { port: number }).port, host: "127.0.0.1" });
    await new Promise((resolve) => beside.once("connect", resolve));
    const main = client(port0, "", false);
    await new Promise((resolve) => main.socket.once("connect", resolve));
    await pause(50);
    // Both writes leave in one turn, the neighbour's first.
    beside.write("x"); main.socket.write(upgradeRequest("/v1/test-stuck"));
    setTimeout(() => { beside.destroy(); other.close(); }, 1_000);`);
  }
  // After the server armed its limit, before the test's own stamp. WINDOW: how long that takes without a stand-still.
  if (AT === "armgap") {
    const stall = `    app.server.once("upgrade", () => { ${still} });\n`;
    return FILE === "new" || FILE === "advice" ? swap(swap(text, "    let upgradedAt", `${stall}    let upgradedAt`), STUCK, watch + STUCK) : swap(text, STUCK, watch + stall + STUCK);
  }
  if (AT === "window") {
    return swap(swap(text, STAMP, `    let from = 0;\n    app.server.once("upgrade", () => { upgradedAt = performance.now(); ${say('"LIVED window ms " + (upgradedAt - from)')} ${say('"STALLED window"')} });`),
      STUCK, `    app.server.prependOnceListener("upgrade", () => { from = performance.now(); });\n${STUCK}`);
  }
  if (AT === "lost") return swap(text, STUCK, `    const port0 = await startServer(app, 0);\n    app.server.removeAllListeners("upgrade");\n    client(port0, upgradeRequest("/v1/test-stuck"), false);`);
  if (/^\d+$/.test(AT)) return swap(text, STUCK, `${watch}${STUCK}\n    setTimeout(() => { ${still} }, ${AT});`);
  return swap(text, STUCK, watch + put[AT] + STUCK);
}

export default {
  test: { testTimeout: 15_000, hookTimeout: 15_000 },
  plugins: [{
    name: "smallb-o", enforce: "pre",
    transform(source, id) {
      if (id.endsWith("/backend/src/upgrade.test.ts")) return `${test(source)}\n${say(`"TEST ${FILE} ${AT}"`)}`;
      if (LIMIT !== "" && id.endsWith("/backend/src/app.ts")) {
        return `${swap(source, ARM, `${say(`"ARMED ${LIMIT}"`)} socket.setTimeout?.(${LIMIT}, () => socket.destroy());`)}\n${say(`"FAULT ${LIMIT}"`)}`;
      }
    },
  }],
};

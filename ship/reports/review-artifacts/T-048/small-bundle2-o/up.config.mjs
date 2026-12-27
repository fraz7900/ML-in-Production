// Review only (small bundle round 2, O). In memory. FILE = new | round1; LIMIT = planted limit or fault; AT = where 600 ms of stand-still falls.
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
const ARM = "socket.setTimeout?.(upgradeLimitMs, () => socket.destroy());";
const LAST = "    expect(performance.now() - armedAt).toBeGreaterThan(TEST_UPGRADE_LIMIT_MS - 500);";
// How long the server really held it, measured without the test's own means.
const watch = `    app.server.prependOnceListener("upgrade", (_r, socket) => { const from = performance.now();
      socket.once("close", () => { ${say('"LIVED " + Math.round(performance.now() - from)')} }); });\n`;

function test(source) {
  const text = FILE === "new" ? source : readFileSync(path.join(here, `upgrade-${FILE}.txt`), "utf8");
  const measured = FILE === "new" ? swap(text, LAST, `    ${say('"MEASURED " + Math.round(performance.now() - armedAt)')}\n${LAST}`) : text;
  // Every call of setTimeout on any socket of this worker with a limit above 0, below the test's wrapper, with its caller.
  if (AT === "calls") {
    return swap(measured, STUCK, `    const real = Socket.prototype.setTimeout;
    Socket.prototype.setTimeout = function (this: Socket, ...args: never[]) {
      const back = (real as (...all: never[]) => Socket).apply(this, args);
      const by = (new Error().stack ?? "").split("\\n").slice(2, 4).map((line) => line.trim().replace(/\\(.*\\/(?=[^/]+$)/, "(")).join(" < ");
      if (args[0] as number > 0 || this.server !== undefined) ${say('`CALL ${String(args[0])} args ${args.length} own ${String(Object.hasOwn(this, "setTimeout"))} same ${String(back === this)} by ${by}`')}
      return back;
    } as never;
    app.server.prependOnceListener("upgrade", (_r, socket) => { ${say('"STALLED calls"')} void socket; });
${watch}${STUCK}`);
  }
  if (AT === "neighbour") {
    return swap(measured, STUCK, `${watch}    const port0 = await startServer(app, 0);
    const { createServer } = await import("node:net");
    const other = createServer((socket) => socket.once("data", () => { ${still} }));
    await new Promise((resolve) => other.listen(0, "127.0.0.1", () => resolve(undefined)));
    const beside = connect({ port: (other.address() as { port: number }).port, host: "127.0.0.1" });
    await new Promise((resolve) => beside.once("connect", resolve));
    const main = client(port0, "", false);
    await new Promise((resolve) => main.socket.once("connect", resolve));
    await pause(50);
    beside.write("x"); main.socket.write(upgradeRequest("/v1/test-stuck"));
    setTimeout(() => { beside.destroy(); other.close(); }, 1_000);`);
  }
  // The request leaves only after the test's pause, with a stand-still just before it.
  if (AT === "late") {
    return swap(measured, STUCK, `${watch}    const main = client(await startServer(app, 0), "", false);
    setTimeout(() => { ${still} main.socket.write(upgradeRequest("/v1/test-stuck")); }, 800);`);
  }
  if (AT === "preaccept") return swap(measured, STUCK, `${watch}${STUCK}\n    ${still}`);
  if (/^\d+$/.test(AT)) return swap(measured, STUCK, `${watch}${STUCK}\n    setTimeout(() => { ${still} }, ${AT});`);
  const put = { "": "", before: "", after: "", gap: `    app.server.once("connection", () => { ${still} });\n`,
    tick: `    app.server.prependOnceListener("upgrade", () => { ${still} });\n`,
    // Behind the server's listener, where round 1's stamp was taken.
    behind: `    app.server.once("upgrade", () => { ${still} });\n` }[AT];
  if (put === undefined) throw new Error(`no such place ${AT}`);
  return swap(measured, STUCK, watch + put + STUCK);
}

const armed = (limit) => `socket.setTimeout?.(${limit}, () => socket.destroy());`;
const FAULTS = {
  never: "", // no call at all
  zero: armed("0"), // a call that sets no limit
  // The right limit first, and a second, shorter one a little later.
  second: `${armed("upgradeLimitMs")} setTimeout(() => socket.setTimeout(1_700), 300);`,
  // The right limit, and a cut that does not go through socket.setTimeout.
  other: `${armed("upgradeLimitMs")} setTimeout(() => socket.destroy(), 2_200);`,
  // The right limit, armed only in a later turn.
  later: `setImmediate(() => { ${armed("upgradeLimitMs")} });`,
  long: armed("30_000"),
};

export default {
  test: { testTimeout: 15_000, hookTimeout: 15_000 },
  plugins: [{
    name: "smallb2-o", enforce: "pre",
    transform(source, id) {
      if (id.endsWith("/backend/src/upgrade.test.ts")) return `${test(source)}\n${say(`"TEST ${FILE} ${AT}"`)}`;
      if (id.endsWith("/backend/src/app.ts") && (LIMIT !== "" || AT === "before" || AT === "after")) {
        const arm = LIMIT === "" ? ARM : (FAULTS[LIMIT] ?? armed(LIMIT));
        return `${swap(source, ARM, `${AT === "before" ? still : ""} ${say(`"ARMED ${LIMIT}"`)} ${arm} ${AT === "after" ? still : ""}`)}\n${say(`"FAULT ${LIMIT}"`)}`;
      }
    },
  }],
};

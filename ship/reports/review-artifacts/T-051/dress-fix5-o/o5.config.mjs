// In memory only. FILE = new (the head), fix4 (3087b4e9), b07 (b07e5ae7), faa (faa74ed4).
// FAULT = one planted product fault. STALL/AT = the process stands still (see the test part below).
// HOLD = somebody outside the test holds the key (0, 0) for HOLD ms in "three closings behind a yes".
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const { FAULT = "none", FILE = "new", STALL = "", AT = "0", HOLD = "" } = process.env;
const here = fileURLToPath(new URL(".", import.meta.url));
const say = (text) => `process.stderr.write("${text}\\n");`;
const LIMIT = "  limitConnections(app, options.upgradeLimitMs ?? UPGRADE_LIMIT_MS);";
const SET = "    latest.set(socket, response);";
const OWE = '  app.server.on("request", owe);';
const PAIR = '  await lockPairKeys(db, [requester, me], "shared");';
const early = (ms) => ["app.ts", LIMIT, `  ${say(`fault_ran=early${ms}`)}\n  limitConnections(app, ${ms});`];
// The connection is cut `ms` after its first answer, whatever was asked.
const cut = (ms) => ["app.ts", SET, `${SET}
    if (!(socket as { seen?: boolean }).seen) { (socket as { seen?: boolean }).seen = true;
      response.once("finish", () => { setTimeout(() => { process.stderr.write("fault_ran=cut${ms} gone=" + socket.destroyed + "\\n");
        socket.destroy(); }, ${ms}); }); }`];
const FAULTS = {
  none: null,
  cut500: cut(500),
  cut1200: cut(1_200),
  early2200: early(2_200),
  early450: early(450),
  // For 150 ms after an answer the connection is being cleaned; a new request in that time is refused by a cut.
  clean150: ["app.ts", OWE, `${OWE}
  const cleaning = new WeakSet<object>();
  const look = (request: IncomingMessage) => {
    if (!cleaning.has(request.socket)) return;
    ${say("fault_ran=clean150")} request.socket.destroy(); };
  app.server.on("request", (request: IncomingMessage, response: ServerResponse) => {
    look(request);
    const { socket } = request;
    response.once("finish", () => { cleaning.add(socket); setTimeout(() => cleaning.delete(socket), 150); }); });
  app.server.on("upgrade", look);`],
  // A connection that asks nothing within 200 ms of its last answer is cut.
  idle200: ["app.ts", OWE, `${OWE}
  const idle = new WeakMap<object, NodeJS.Timeout>();
  const busy = (request: IncomingMessage) => clearTimeout(idle.get(request.socket));
  app.server.on("request", (request: IncomingMessage, response: ServerResponse) => {
    busy(request);
    const { socket } = request;
    response.once("finish", () => { idle.set(socket, setTimeout(() => { ${say("fault_ran=idle200")} socket.destroy(); }, 200)); }); });
  app.server.on("upgrade", busy);`],
  // A connection used a second time is cut 180 ms after that second request came.
  second180: ["app.ts", OWE, `${OWE}
  const used = new WeakSet<object>();
  const count = (request: IncomingMessage) => { const { socket } = request;
    if (used.has(socket)) setTimeout(() => { ${say("fault_ran=second180")} socket.destroy(); }, 180);
    used.add(socket); };
  app.server.on("request", count);
  app.server.on("upgrade", count);`],
  // The yes first waits 150 ms for a key of its own and lets go of it again.
  short_yes: ["talk/accept.ts", PAIR, `
      const other = await services.pool.connect();
      await other.query("BEGIN");
      await other.query("SELECT pg_advisory_xact_lock(4242, hashtext($1))", [id]);
      setTimeout(() => { void other.query("ROLLBACK").finally(() => other.release()); }, 150);
      ${say("fault_ran=short_yes")}
      await db.query("SELECT pg_advisory_lock(4242, hashtext($1))", [id]);
      await db.query("SELECT pg_advisory_unlock(4242, hashtext($1))", [id]);
${PAIR}`],
  no_keys: ["talk/accept.ts", PAIR, `  ${say("fault_ran=no_keys")}`],
};
const swap = (source, from, to) => {
  if (source.split(from).length !== 2) throw new Error(`source drift: ${from}`);
  return source.replace(from, () => to);
};
const still = `Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${Number(STALL)}); ${say(`stalled=${STALL} at=${AT}`)}`;

function changeUpgrade(source) {
  const stuck = `    client(await startServer(app, 0), upgradeRequest("/v1/test-stuck"), false);`;
  const old = "    expect(after).toBeGreaterThan(TEST_UPGRADE_LIMIT_MS - 1_000);";
  const now = "    expect(performance.now() - await acceptedAt).toBeGreaterThan(TEST_UPGRADE_LIMIT_MS - 500);";
  // The server's own clock: how long the connection really lived, the same measure in every version.
  let text = swap(source, stuck, `    app.server.on("connection", (socket) => { const from = performance.now();
      process.stderr.write("accepted\\n");
      socket.once("close", () => process.stderr.write("lived=" + Math.round(performance.now() - from) + "\\n")); });
${stuck}`);
  text = FILE === "new" ? swap(text, now, `    process.stderr.write("measured=" + Math.round(performance.now() - await acceptedAt) + "\\n");\n${now}`)
    : swap(text, old, `    process.stderr.write("measured=" + Math.round(after ?? -1) + "\\n");\n${old}`);
  if (!STALL) return text;
  // "first": as soon as the test's own wait has begun, before the server's first turn. A number: so long after the connect.
  if (AT === "first") return swap(text, stuck, `${stuck}\n    queueMicrotask(() => { ${still} });`);
  // "accept": in the server's own acceptance, so between the acceptance and the reading of the request.
  if (AT === "accept") return swap(text, stuck, `    app.server.once("connection", () => { ${still} });\n${stuck}`);
  if (AT !== "reuse") return swap(text, stuck, `${stuck}\n    setTimeout(() => { ${still} }, ${Number(AT)});`);
  // "reuse": right after the second request is on its way.
  for (const write of [`    one.socket.write("GET /v1/catalog HTTP/1.1`, `    one.socket.write(upgradeRequest("/v1/events")`]) {
    text = swap(text, write, `    setImmediate(() => { ${still} });\n${write}`);
  }
  return text;
}

function changeBeside(source) {
  const line = "      const closes = [await closing(a!, \"one\")";
  let text = source;
  if (STALL) {
    const at = text.indexOf(line);
    const park = '      const saying = await park("slow_yes"';
    text = text.slice(0, at) + swap(text.slice(at, at + 400), park, `      setTimeout(() => { ${still} }, ${Number(AT)});\n${park}`) + text.slice(at + 400);
  }
  if (!HOLD) return text;
  return swap(text, line, `      const gate = globalThis as { outside?: boolean };
      if (!gate.outside) {
        gate.outside = true;
        const other = await suite.pool.connect();
        await other.query("BEGIN");
        await other.query("SELECT pg_advisory_xact_lock(0, 0)");
        ${say("outside_holds")}
        setTimeout(() => { void other.query("ROLLBACK").finally(() => { ${say("outside_let_go")} other.release(); }); }, ${Number(HOLD)});
      } else ${say("tried_again")}
${line}`);
}

export default {
  test: { testTimeout: 15_000, hookTimeout: 15_000 },
  plugins: [{
    name: "dressfix5-o", enforce: "pre",
    transform(source, id) {
      const test = /\/src\/(?:talk\/)?(upgrade|accept-beside)\.test\.ts$/.exec(id)?.[1];
      if (test) {
        process.stderr.write(`file_loaded=${test}:${FILE}\n`);
        const text = FILE === "new" ? source : readFileSync(`${here}old/${test}-${FILE}.test.ts`, "utf8");
        return test === "upgrade" ? changeUpgrade(text) : changeBeside(text);
      }
      if (!FAULTS[FAULT]) return;
      const [file, from, to] = FAULTS[FAULT];
      if (!id.endsWith(`/backend/src/${file}`)) return;
      process.stderr.write(`fault_loaded=${FAULT}\n`);
      return swap(source, from, to);
    },
  }],
};

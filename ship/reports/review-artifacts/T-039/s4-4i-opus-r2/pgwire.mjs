// node data/s4-4i-opus-r2/pgwire.mjs   The REAL pg client against a pretend Postgres (own port, nothing of 5432) that stops answering.
// Without an argument it runs each case in a process of its own and sees whether that process ends by itself.
import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
const CASES = ["create-silent", "create-refused", "drop-silent", "stop-drop-silent", "connect-silent", "create-late", "others-default"];
const which = process.argv[2];
if (!which) {
  for (const name of CASES) {
    const from = performance.now();
    const res = spawnSync(process.execPath, [fileURLToPath(import.meta.url), name], { encoding: "utf8", timeout: 12_000, env: { PATH: process.env.PATH, HOME: process.env.HOME, TSX_DISABLE_CACHE: "1" } });
    console.log(`\n## ${name}: ${res.signal ? `DID NOT END (${res.signal})` : `ended by itself, code ${res.status}`}, ${Math.round(performance.now() - from)} ms\n${res.stdout}${res.stderr.slice(0, 600)}`);
  }
  process.exit(0);
}
const { register } = await import("../../projects/yaarian/node_modules/tsx/dist/esm/api/index.mjs");
register();
const { withBackend } = await import("../../projects/yaarian/scripts/e2e-backend.ts");
const { dropIsolatedDatabase } = await import("../../projects/yaarian/scripts/phone-test-cleanup.ts");
const { formatBackendStepFailure } = await import("../../projects/yaarian/scripts/phone-call-test-messages.ts");
const { createRequire } = await import("node:module");
const { Client } = createRequire(fileURLToPath(new URL("../../projects/yaarian/package.json", import.meta.url)))("pg");
const msg = (type, body) => { const b = Buffer.alloc(5 + body.length); b.write(type); b.writeInt32BE(4 + body.length, 1); body.copy(b, 5); return b; };
const ready = msg("Z", Buffer.from("I"));
const databases = new Set(), log = [];
const server = createServer({ allowHalfOpen: true }, (socket) => {
  socket.on("error", () => {});
  let started = false;
  socket.on("data", (data) => {
    if (!started) { started = true; if (which !== "connect-silent") socket.write(Buffer.concat([msg("R", Buffer.alloc(4)), ready])); return; }
    // Goodbye: Postgres closes. Without this an idle connection stays open, as with a frozen server.
    if (data[0] === 0x58 && !process.env.FROZEN) return void socket.end();
    if (data[0] !== 0x51) return;
    const sql = data.subarray(5, data.length - 1).toString(), name = /"(.+)"/.exec(sql)?.[1];
    log.push(sql.split(" ").slice(0, 4).join(" "));
    const done = () => { if (sql.startsWith("CREATE")) databases.add(name); else databases.delete(name); if (!socket.destroyed) socket.write(Buffer.concat([msg("C", Buffer.from("OK\0")), ready])); };
    if (which === "create-refused" && sql.startsWith("CREATE")) return void socket.write(Buffer.concat([msg("E", Buffer.from("SERROR\0C55006\0Msource database is being accessed\0\0")), ready]));
    // Postgres goes on with a CREATE also when the client has left.
    if (which === "create-late" && sql.startsWith("CREATE")) return void setTimeout(done, 600);
    if (which.includes("silent") && sql.startsWith(which.startsWith("create") ? "CREATE" : "DROP")) return;
    done();
  });
});
server.listen(0, "127.0.0.1");
await new Promise((d) => server.once("listening", d));
server.unref();
const port = server.address().port;
const client = (url) => { const u = new URL(url); u.port = String(port); return new Client({ connectionString: u.href, connectionTimeoutMillis: 500 }); };
const from = performance.now();
const said = (e) => ({ ms: Math.round(performance.now() - from), message: e?.message.replace(/yaarian_e2e_\w+/g, "<name>"), screen: e && formatBackendStepFailure(e).slice(0, 110) });
if (which === "stop-drop-silent") {
  const error = await dropIsolatedDatabase(`yaarian_e2e_${"a".repeat(24)}`, client, 300).then(() => null, (e) => e);
  console.log(JSON.stringify(said(error)));
} else {
  let planned;
  const error = await withBackend(async () => {}, {
    ...(which === "others-default" ? {} : { dbTimeoutMs: 300 }),
    createAdminClient: client, onDatabasePlanned: (n) => { planned = n; },
    spawnImpl: () => { const c = Object.assign(new EventEmitter(), { pid: undefined, exitCode: 1, signalCode: null, kill: () => true }); return c; },
  }).then(() => null, (e) => e);
  console.log(JSON.stringify(said(error)));
  if (which === "create-late") {
    await dropIsolatedDatabase(planned, client, 300);
    console.log("--stop dropped at", Math.round(performance.now() - from), "ms, there now:", databases.size);
    await new Promise((d) => setTimeout(d, 900));
    console.log("a moment later there:", databases.size);
  }
}
console.log(log.map((l) => l.replace(/yaarian_e2e_\w+/g, "<name>")).join(" | "));

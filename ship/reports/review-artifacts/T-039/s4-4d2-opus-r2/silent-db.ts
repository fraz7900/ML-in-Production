/** The real openRunDatabase against a tiny stand-in for Postgres on a free port, which goes silent when told. */
import { createServer, type Socket } from "node:net";

const msg = (type: string, body: Buffer) => {
  const head = Buffer.alloc(5);
  head.write(type, 0, "latin1");
  head.writeInt32BE(body.length + 4, 1);
  return Buffer.concat([head, body]);
};
const int32 = (n: number) => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b; };
const READY = msg("Z", Buffer.from("I"));
let silent = false;
const sockets = new Set<Socket>();
const closed: number[] = [];
// Half open: like a frozen server, it does not answer the client's goodbye by itself.
const server = createServer({ allowHalfOpen: true }, (socket) => {
  sockets.add(socket);
  socket.on("error", () => {});
  socket.on("close", () => { closed.push(performance.now()); sockets.delete(socket); });
  let begun = false;
  socket.on("data", (data) => {
    if (silent) return;
    if (!begun) {
      if (data.length === 8) return void socket.write("N"); // a question for TLS
      begun = true;
      socket.write(Buffer.concat([msg("R", int32(0)), READY]));
      return;
    }
    const type = String.fromCharCode(data[0]!);
    if (type === "X") return void socket.end();
    if (type === "Q") socket.write(Buffer.concat([msg("C", Buffer.from("SELECT 0\0")), READY]));
  });
});
await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
const { port } = server.address() as { port: number };
// The adapter's address is fixed (5432). Every client of this process goes to my stand-in, never to the real Postgres.
const { default: pg } = await import("../../projects/yaarian/node_modules/pg/esm/index.mjs" as string);
const connect = pg.Client.prototype.connect;
pg.Client.prototype.connect = function (this: { port: number; host: string }, ...args: unknown[]) {
  this.port = port;
  this.host = "127.0.0.1";
  return connect.apply(this, args);
};
const { openRunDatabase } = await import("../../projects/yaarian/scripts/phone-record-io.js");
const name = `yaarian_e2e_${"a".repeat(24)}`;
const timed = async (what: string, act: () => Promise<unknown>) => {
  const from = performance.now();
  const how = await act().then(() => "came back", (error: Error) => `failed (${error.message})`);
  console.log(`${what}: ${how} after ${Math.round(performance.now() - from)} ms; open sockets ${sockets.size}`);
};
const well = await openRunDatabase(name);
await timed("healthy: query", () => well.query("SELECT 1"));
await timed("healthy: end", () => well.end());
const idle = await openRunDatabase(name);
await idle.query("SELECT 1");
silent = true;
await timed("silent while idle: end", () => idle.end());
silent = false;
const asked = await openRunDatabase(name);
silent = true;
await timed("silent while asked: query", () => asked.query("SELECT 1"));
await timed("silent while asked: end", () => asked.end());
await timed("silent from the start: open", () => openRunDatabase(name));
await new Promise((done) => setTimeout(done, 200));
console.log(`sockets still open at the end: ${sockets.size}`);
server.close();

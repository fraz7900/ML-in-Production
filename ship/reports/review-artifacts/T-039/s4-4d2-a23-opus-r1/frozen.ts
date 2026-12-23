/** A Postgres that stops answering (paused container, sleeping computer): does closing the recorder's client come back?
 *  Same client options as openRunDatabase, through a small proxy that can go silent. argv: idle | asked */
import { connect, createServer, type Socket } from "node:net";
import { once } from "node:events";
import pg from "../../projects/yaarian/node_modules/pg/lib/index.js";

const how = process.argv[2];
let frozen = false;
const sockets: Socket[] = [];
const proxy = createServer({ allowHalfOpen: true }, (near) => {
  const far = connect({ port: 5432, host: "127.0.0.1" });
  sockets.push(near, far);
  near.on("error", () => {}); far.on("error", () => {});
  near.on("data", (data) => { if (!frozen) far.write(data); });
  far.on("data", (data) => { if (!frozen) near.write(data); });
});
proxy.listen(0, "127.0.0.1");
await once(proxy, "listening");
const { port } = proxy.address() as { port: number };
const client = new pg.Client({
  connectionString: `postgresql://yaarian:yaarian_dev_only@127.0.0.1:${port}/postgres`, // pragma: allowlist secret
  connectionTimeoutMillis: 2_500, query_timeout: 2_500, options: "-c default_transaction_read_only=on",
});
client.on("error", () => {});
await client.connect();
await client.query("SELECT 1");
frozen = true;
const began = performance.now();
if (how === "asked") await client.query("SELECT 1").catch((error: Error) => console.log("query:", error.message, Math.round(performance.now() - began)));
const back = await Promise.race([client.end().then(() => "came back"), new Promise((done) => setTimeout(() => done("NOT BACK after 20 s"), 20_000))]);
console.log(`${how}: end() ${back} (${Math.round(performance.now() - began)} ms)`);
for (const socket of sockets) socket.destroy();
process.exit(0);

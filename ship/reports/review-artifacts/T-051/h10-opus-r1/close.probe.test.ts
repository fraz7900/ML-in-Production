// Fresh Opus, T-051 H12a: does an "Upgrade" request to an ordinary route keep app.close() from ending? With and without the slice's setting.
import { connect } from "node:net";

import { afterAll, beforeAll, it } from "vitest";

import { buildApp, startServer } from "@src/app.js";
import { isolatedDatabase } from "@src/test-db.js";

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { db = await isolatedDatabase(); });
afterAll(async () => { await db?.close(); });

const ask = (port: number, path: string, upgrade: boolean) => new Promise<string>((resolve) => {
  let text = "";
  const socket = connect(port, "127.0.0.1", () => socket.write([`GET ${path} HTTP/1.1`, "Host: x",
    ...(upgrade ? ["Connection: Upgrade", "Upgrade: websocket", "Sec-WebSocket-Version: 13", `Sec-WebSocket-Key: ${Buffer.alloc(16).toString("base64")}`]
      : ["Connection: close"]), "", ""].join("\r\n")));
  socket.setTimeout(1_500, () => socket.destroy());
  socket.on("data", (chunk) => { text += chunk; }).on("error", () => undefined).on("close", () => resolve(text.split("\r\n")[0]!));
});

for (const [name, lowest, path, upgrade] of [
  ["setting, refused route, no upgrade", "2.0.0", "/v1/discovery", false],
  ["setting, refused route, upgrade", "2.0.0", "/v1/discovery", true],
  ["no setting, same route, upgrade", undefined, "/v1/discovery", true],
  ["no setting, /health, upgrade", undefined, "/health", true],
] as const) {
  it(name, async () => {
    const app = buildApp({ ...db, config: { ...db.config, MIN_CLIENT_VERSION: lowest } });
    const port = await startServer(app, 0);
    const answer = await ask(port, path, upgrade);
    const start = Date.now();
    const ended = await Promise.race([app.close().then(() => "closed"), new Promise((resolve) => setTimeout(() => resolve("STILL OPEN"), 8_000))]);
    console.log(`CLOSE ${name}: ${answer} -> ${ended} after ${Date.now() - start} ms`);
  });
}

for (const [name, lowest, path] of [["setting, refused route", "2.0.0", "/v1/discovery"], ["setting, unknown path", "2.0.0", "/v1/nothing"],
  ["setting, listed route", "2.0.0", "/v1/me"], ["no setting, same route", undefined, "/v1/discovery"]] as const) {
  it(`leftover sockets: ${name}`, async () => {
    const app = buildApp({ ...db, config: { ...db.config, MIN_CLIENT_VERSION: lowest } });
    const port = await startServer(app, 0);
    const answers = await Promise.all(Array.from({ length: 200 }, () => ask(port, path, true)));
    // Every client has gone; five seconds later the server is asked what it still holds.
    await new Promise((resolve) => setTimeout(resolve, 5_000));
    const held = await new Promise((resolve) => app.server.getConnections((_error, count) => resolve(count)));
    console.log(`HELD ${name}: ${[...new Set(answers)].join(" / ")} -> ${held} of 200 sockets still held 5 s after every client left`);
    void app.close();
  });
}

it("lists the schemas that suites left", async () => {
  const { rows } = await db.pool.query(`SELECT n.nspname, (SELECT count(*)::int FROM pg_stat_activity WHERE application_name = left(n.nspname, 63)) AS users
    FROM pg_namespace n WHERE n.nspname LIKE 'suite\\_%' OR n.nspname LIKE 't051opus%' ORDER BY n.oid`);
  console.log(`SCHEMAS ${JSON.stringify(rows)}`);
});

// F-T-051-71 (H12a, 811a3015): with MIN_CLIENT_VERSION set, an upgrade request to a refused route leaves its socket on the
// server for good, and app.close() never ends. No sign-in, no code, no limit. The hook of the slice throws before the hook of
// @fastify/websocket has marked the request, so that plugin's onResponse does not destroy the socket.
// Red at 811a3015 for the two cases with the setting; green for the two without.
import { connect } from "node:net";

import { afterAll, beforeAll, expect, it } from "vitest";

import { buildApp, startServer } from "@src/app.js";
import { isolatedDatabase } from "@src/test-db.js";

const CLIENTS = 50;
// F71_HOLD_MS: how long after the last client has left the server is asked.
const HOLD_MS = Number(process.env.F71_HOLD_MS ?? 3_000);
let db: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { db = await isolatedDatabase(); });
afterAll(async () => { await db?.close(); });

const upgradeAndLeave = (port: number) => new Promise<string>((resolve) => {
  let text = "";
  const socket = connect(port, "127.0.0.1", () => socket.write(["GET /v1/discovery HTTP/1.1", "Host: x", "Connection: Upgrade", "Upgrade: websocket",
    "Sec-WebSocket-Version: 13", `Sec-WebSocket-Key: ${Buffer.alloc(16).toString("base64")}`, "", ""].join("\r\n")));
  socket.on("data", (chunk) => { text += chunk; if (text.includes("}")) socket.destroy(); });
  socket.on("error", () => undefined).on("close", () => resolve(text.split("\r\n")[0]!));
});

for (const [name, lowest, status] of [["with the setting", "2.0.0", "HTTP/1.1 403 Forbidden"], ["without it", undefined, "HTTP/1.1 401 Unauthorized"]] as const) {
  it(`${name}: a refused upgrade leaves no socket behind`, async () => {
    const app = buildApp({ ...db, config: { ...db.config, MIN_CLIENT_VERSION: lowest } });
    const port = await startServer(app, 0);
    const answers = new Set(await Promise.all(Array.from({ length: CLIENTS }, () => upgradeAndLeave(port))));
    await new Promise((resolve) => setTimeout(resolve, HOLD_MS));
    const held = await new Promise((resolve) => app.server.getConnections((_error, count) => resolve(count)));
    void app.close();
    expect({ answers: [...answers], held }).toEqual({ answers: [status], held: 0 });
  }, HOLD_MS + 30_000);

  it(`${name}: the server still stops after one refused upgrade`, async () => {
    const app = buildApp({ ...db, config: { ...db.config, MIN_CLIENT_VERSION: lowest } });
    await upgradeAndLeave(await startServer(app, 0));
    const ended = await Promise.race([app.close().then(() => "stopped"), new Promise((resolve) => setTimeout(() => resolve("still open after 10 s"), 10_000))]);
    expect(ended).toBe("stopped");
  });
}

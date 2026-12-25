// Can the Upgrade header be dropped by Node's header count, so that the condition in endRefusedUpgrades does not see it?
import { connect } from "node:net";

import { afterAll, beforeAll, expect, it } from "vitest";

import { buildApp, startServer } from "@src/app.js";
import { isolatedDatabase } from "@src/test-db.js";

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
let db: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { db = await isolatedDatabase(); });
afterAll(async () => { await db?.close(); });

it.concurrent.each([900, 980, 990, 994, 995, 996, 997, 998, 999, 1_000, 1_001, 1_010])("%s short headers before the Upgrade", async (count) => {
  const app = buildApp(db);
  const port = await startServer(app, 0);
  let answer = "";
  const socket = connect({ port, host: "127.0.0.1", allowHalfOpen: true }, () => socket.write(["GET /v1/% HTTP/1.1", "Host: x",
    ...Array.from({ length: count }, () => "a:"), "Connection: Upgrade", "Upgrade: websocket", "", ""].join("\r\n")));
  socket.on("data", (chunk) => { answer += chunk; }).on("error", () => undefined);
  await pause(1_500);
  const held = await new Promise((resolve) => app.server.getConnections((_error, open) => resolve(open)));
  socket.destroy();
  void app.close();
  process.stderr.write(`HEADERS ${count} | ${answer.split("\r\n")[0]} | held ${held}\n`);
  expect(held).toBe(0);
});

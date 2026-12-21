// PR #143 Opus round-1 probe: what the app logs while binding the webhook listener, on a bind failure, and on close.
// No address, port, URL or raw error text may reach a log line.
import { createServer, type AddressInfo } from "node:net";

import { expect, it } from "vitest";

import { buildApp, startServer } from "../../src/app.js";
import { readConfig } from "../../src/config.js";

it("logs no address, port or raw error while binding, failing to bind and closing the webhook listener", async () => {
  const lines: string[] = [];
  const ok = buildApp({ config: readConfig({ DEPLOY_ENV: "test", LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_WEBHOOK_PORT: "0" }),
    log: (line) => lines.push(line) });
  const apiPort = await startServer(ok, 0);
  const webhookPort = ok.webhookAddress()!.port;
  await ok.close();

  const blocker = createServer();
  await new Promise<void>((resolve) => blocker.listen(0, "127.0.0.1", resolve));
  const busy = (blocker.address() as AddressInfo).port;
  const failing = buildApp({ config: readConfig({ DEPLOY_ENV: "test", LIVEKIT_WEBHOOK_ENABLED: "true",
    LIVEKIT_WEBHOOK_PORT: String(busy) }), log: (line) => lines.push(line) });
  await expect(startServer(failing, 0)).rejects.toThrow();
  await failing.close();
  await new Promise((resolve) => blocker.close(resolve));

  console.info(JSON.stringify(lines));
  for (const port of [apiPort, webhookPort, busy]) expect(lines.join("\n")).not.toContain(String(port));
  expect(lines.join("\n")).not.toMatch(/127\.0\.0\.1|EADDRINUSE|listening/i);
});

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, expect, it } from "vitest";

import { readConfig } from "./config.js";
import { liveKitMedia, RoomCreateNotSent } from "./rooms/media.js";

// Round-2 Opus probe: transport classification for failures AFTER the request was sent (M3 survived the suite).
const servers: Server[] = [];
const log = (record: object) => { process.stdout.write(`PROBE ${JSON.stringify(record)}\n`); };
afterEach(() => { for (const server of servers.splice(0)) { server.closeAllConnections(); server.close(); } });

async function serve(onRequest: Parameters<typeof createServer>[1]) {
  const hits = { n: 0 };
  const server = createServer((request, response) => { hits.n++; onRequest!(request, response); });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  const media = liveKitMedia(readConfig({ NODE_ENV: "test", DEPLOY_ENV: "test",
    LIVEKIT_URL: `ws://127.0.0.1:${(server.address() as AddressInfo).port}` }));
  return { media, hits };
}

it.each([
  ["reset after the request arrived", (request: import("node:http").IncomingMessage) => {
    request.on("data", () => undefined);
    request.on("end", () => request.socket.destroy());
  }],
  ["timeout (never answers)", (request: import("node:http").IncomingMessage) => { request.resume(); }],
  ["200 with a truncated body", (request: import("node:http").IncomingMessage, response: import("node:http").ServerResponse) => {
    request.resume();
    response.writeHead(200, { "content-type": "application/json", "content-length": "100" });
    response.write('{"name":"call_x"');
    setTimeout(() => request.socket.destroy(), 20);
  }],
] as const)("PROBE-G CreateRoom %s is uncertain, not 'not sent'", async (label, handler) => {
  const { media, hits } = await serve(handler as never);
  const started = Date.now();
  const failure: unknown = await media.open("call_x", "nonce").then(() => "resolved", (error: unknown) => error);
  log({ probe: "G", label, hits: hits.n, ms: Date.now() - started,
    outcome: failure === "resolved" ? "resolved" : (failure as Error).constructor.name, notSent: failure instanceof RoomCreateNotSent });
  expect(hits.n).toBe(1);
  expect(failure).not.toBe("resolved");
  expect(failure).not.toBeInstanceOf(RoomCreateNotSent);
}, 10_000);

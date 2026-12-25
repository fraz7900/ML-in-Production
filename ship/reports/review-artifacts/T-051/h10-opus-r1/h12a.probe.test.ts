// Fresh Opus, round 1 of T-051 H12a at 811a3015: odd headers, methods and paths over a raw socket. Prints what it sees.
import { randomUUID } from "node:crypto";
import { connect } from "node:net";

import { afterAll, beforeAll, expect, it } from "vitest";

import { buildApp, startServer } from "@src/app.js";
import { OPEN_TO_OLD_APPS } from "@src/client-version.js";
import { isolatedDatabase } from "@src/test-db.js";

const LOWEST = "2.10.3";
let db: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let port: number;
const logs: string[] = [];

beforeAll(async () => {
  db = await isolatedDatabase();
  app = buildApp({ ...db, config: { ...db.config, CONSENT_V3_ENABLED: true, MIN_CLIENT_VERSION: LOWEST,
    LIVEKIT_WEBHOOK_ENABLED: true, LIVEKIT_WEBHOOK_PORT: 0 }, log: (line) => logs.push(line) });
  port = await startServer(app, 0);
});
afterAll(async () => { await app?.close(); await db?.close(); });

// One request, word for word; the status line and the body.
const raw = (lines: string[], to = port, body = "") => new Promise<string>((resolve, reject) => {
  let text = "";
  const socket = connect(to, "127.0.0.1", () => socket.write(`${lines.join("\r\n")}\r\n\r\n${body}`));
  socket.setTimeout(3_000, () => socket.destroy());
  socket.on("data", (chunk) => { text += chunk; }).on("error", reject)
    .on("close", () => resolve(`${text.split("\r\n")[0]} | ${text.split("\r\n\r\n").slice(1).join(" ").slice(0, 120)}`));
});
const get = (headers: string[], path = "/v1/catalog", method = "GET") =>
  raw([`${method} ${path} HTTP/1.1`, "Host: x", "Connection: close", ...headers]);

it("prints headers", async () => {
  const cases: Record<string, string[]> = {
    lowest: [`Client-Version: ${LOWEST}`],
    lowerCaseName: [`client-version: ${LOWEST}`],
    spacesAround: [`Client-Version:    ${LOWEST}   `],
    tabAround: [`Client-Version:\t${LOWEST}\t`],
    folded: [`Client-Version: ${LOWEST}`, " "],
    foldedMore: ["Client-Version: 2.10", " .3"],
    twice: [`Client-Version: ${LOWEST}`, `Client-Version: ${LOWEST}`],
    twiceOneEmpty: [`Client-Version: ${LOWEST}`, "Client-Version: "],
    twiceOtherCase: ["Client-Version: 1.0.0", `CLIENT-VERSION: ${LOWEST}`],
    none: [],
    underscore: [`Client_Version: ${LOWEST}`],
    big: ["Client-Version: 9999.9999.9999"],
    tooBig: ["Client-Version: 99999.0.0"],
    unicode: ["Client-Version: ２.10.3"],
  };
  for (const [name, headers] of Object.entries(cases)) console.log(`HEADER ${name}: ${await get(headers)}`);
});

it("prints methods and paths, with an old version", async () => {
  const old = ["Client-Version: 1.0.0"];
  for (const method of ["HEAD", "OPTIONS", "TRACE", "PATCH", "PROPFIND"]) console.log(`METHOD ${method}: ${await get(old, "/v1/catalog", method)}`);
  for (const path of ["/v1/catalog/", "//v1/catalog", "/v1//catalog", "/V1/catalog", "/v1/%63atalog", "/%761/catalog", "/v1/catalog?x=1",
    "/v1/catalog;x", "/v1/me/../catalog", "/v1/friendships/x/messages", "/v1/friendships/%2Fv1%2Fcatalog/messages",
    "/v1/calls/x", "/v1/calls/", "/v1/profiles/", "/health", "/healthz", "/ready", "/", "http://x/v1/catalog"]) {
    console.log(`PATH ${path}: ${await get(old, path)}`);
  }
  console.log(`POST /v1/calls: ${await raw(["POST /v1/calls HTTP/1.1", "Host: x", "Connection: close", ...old, "Content-Type: application/json", "Content-Length: 1"], port, "{")}`);
  console.log(`POST /v1/calls/: ${await raw(["POST /v1/calls/ HTTP/1.1", "Host: x", "Connection: close", ...old, "Content-Length: 0"])}`);
  console.log(`POST /v1/blocks no key: ${await raw(["POST /v1/blocks HTTP/1.1", "Host: x", "Connection: close", ...old, "Content-Type: application/json", "Content-Length: 2"], port, "{}")}`);
  console.log(`upgrade on a refused route: ${await raw(["GET /v1/discovery HTTP/1.1", "Host: x", "Connection: Upgrade", "Upgrade: websocket",
    "Sec-WebSocket-Version: 13", "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==", ...old])}`); // pragma: allowlist secret
});

it("lets the WebSocket and the webhook listener in without a version", async () => {
  const made = await app.inject({ method: "POST", url: "/v1/accounts", headers: { "client-version": LOWEST }, payload: {
    installId: randomUUID(), handle: "sock_et", clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
  expect(made.statusCode).toBe(201);
  const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", made.json().sessionToken]);
  const opened = await new Promise((resolve) => { socket.onopen = () => resolve("open"); socket.onerror = () => resolve("error"); });
  socket.close();
  expect(opened).toBe("open");
  const hook = app.webhookAddress()!.port;
  console.log(`WEBHOOK: ${await raw(["POST /livekit/webhook HTTP/1.1", "Host: x", "Connection: close", "Content-Length: 0"], hook)}`);
  console.log(`WEBHOOK GET: ${await raw(["GET /v1/catalog HTTP/1.1", "Host: x", "Connection: close"], hook)}`);
  console.log(`LOG words: ${[...new Set(logs.map((line) => JSON.parse(line).error))].join(" ")}`);
  expect(logs.join("")).not.toMatch(/2\.10|9999|1\.0\.0/);
  expect(OPEN_TO_OLD_APPS.size).toBe(30);
});

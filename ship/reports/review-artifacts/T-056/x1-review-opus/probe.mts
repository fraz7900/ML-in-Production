// Real sockets against the real app: every route with a body, early refusal, what happens to the connection, the log,
// and the replies under the limit (section "parity", compared between the head and the base option).
import { createHash } from "node:crypto";
import diagnostics from "node:diagnostics_channel";
import { connect, type AddressInfo, type Socket } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";

import { buildApp } from "../../projects/yaarian/services/backend/src/app.ts";
import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.ts";

const LIMIT = 16_384;
const MARK = "BODYMARK";
const routes: { method: string; url: string }[] = [];
diagnostics.subscribe("fastify.initialization", (message) => {
  const { fastify } = message as { fastify: { addHook(name: string, hook: (route: { method: string | string[]; url: string }) => void): void } };
  fastify.addHook("onRoute", (route) => { for (const method of [route.method].flat()) routes.push({ method, url: route.url }); });
});

const db = await isolatedDatabase();
const lines: string[] = [];
const start = async (extra: object) => {
  const app = buildApp({ config: { ...db.config, CONSENT_V3_ENABLED: true, ...extra }, pool: db.pool, redisPrefix: db.redisPrefix, log: (line) => lines.push(line) });
  await app.listen({ host: "127.0.0.1", port: 0 });
  return { app, port: (app.server.address() as AddressInfo).port };
};
const { app, port } = await start({});
const all = routes.splice(0);
const strict = await start({ MIN_CLIENT_VERSION: "9.0.0" });

interface Seen { status: number; head: string; body: string; ms: number; closedMs: number | null; taken: number }
/** Sends raw bytes, then (optionally) goes on sending filler for as long as the server takes it. */
async function raw(to: number, first: string | Buffer, more?: Buffer, wait = 400): Promise<Seen> {
  const began = performance.now();
  return await new Promise((resolve) => {
    let text = ""; let ms = 0; let closedMs: number | null = null; let taken = 0; let done = false;
    const socket: Socket = connect(to, "127.0.0.1");
    const finish = () => {
      if (done) return;
      done = true;
      const [head = "", ...rest] = text.split("\r\n\r\n");
      resolve({ status: Number(head.split(" ")[1] ?? 0), head, body: rest.join("\r\n\r\n"), ms, closedMs, taken });
      socket.destroy();
    };
    socket.setEncoding("latin1");
    socket.on("data", (part: string) => { if (!ms) { ms = performance.now() - began; setTimeout(finish, wait); } text += part; });
    socket.on("close", () => { closedMs = performance.now() - began; finish(); });
    socket.on("error", () => undefined);
    setTimeout(finish, 4_000);
    socket.write(first);
    const pump = () => {
      if (done || more === undefined || socket.destroyed) return;
      taken = socket.bytesWritten;
      if (socket.write(more)) setImmediate(pump); else socket.once("drain", pump);
    };
    if (more) pump();
  });
}
const path = (url: string) => url.replace(/:\w+/g, "x");
const head = (method: string, url: string, headers: string[]) => `${method} ${url} HTTP/1.1\r\nhost: x\r\n${headers.join("\r\n")}\r\n\r\n`;
const JSON_TYPE = "content-type: application/json";
const filler = (size: number) => `{"m":"${MARK}"}`.padEnd(size);
const chunk = (text: string) => `${Buffer.byteLength(text).toString(16)}\r\n${text}\r\n`;

const table: Record<string, number> = {};
const count = (word: string) => { table[word] = (table[word] ?? 0) + 1; };
const withBody = all.filter(({ method }) => !["GET", "HEAD", "TRACE"].includes(method));
console.log("routes", all.length, "with a body", withBody.length);
console.log(withBody.map(({ method, url }) => `${method} ${url}`).join("\n"));

// "parity": only the last section. "routes": only the limit of every route.
const mode = process.argv[2] ?? "all";
if (mode !== "parity") for (const { method, url } of withBody) {
  const at = path(url);
  const cases: [string, string][] = [
    ["length 16385, no body byte sent", head(method, at, [JSON_TYPE, `content-length: ${LIMIT + 1}`])],
    ["chunked 16385, no end", head(method, at, [JSON_TYPE, "transfer-encoding: chunked"]) + chunk(filler(LIMIT + 1))],
    ["length 16384 whole", head(method, at, [JSON_TYPE, `content-length: ${LIMIT}`]) + filler(LIMIT)],
  ];
  const got = await Promise.all(cases.map(([, bytes]) => raw(port, bytes, undefined, 30)));
  got.forEach((seen, index) => {
    const over = index < 2;
    const right = over ? seen.status === 413 && seen.body === '{"error":"bad_request"}' : seen.status !== 413 && seen.status !== 0;
    count(`${cases[index]![0]}: ${right ? "as wanted" : "WRONG"}`);
    if (!right) console.log("WRONG", method, url, cases[index]![0], seen.status, seen.body.slice(0, 80));
  });
}
console.log("every route", table);

const big = [`content-length: ${LIMIT + 1}`];
const other: [string, number, string][] = [
  ["unknown path", port, head("POST", "/v1/nothing", [JSON_TYPE, ...big])],
  ["text/plain", port, head("POST", "/v1/blocks", ["content-type: text/plain", ...big])],
  ["unknown type", port, head("POST", "/v1/blocks", ["content-type: application/xml", ...big])],
  ["no type", port, head("POST", "/v1/blocks", big)],
  ["GET with a body", port, head("GET", "/health", [JSON_TYPE, ...big]) + filler(LIMIT + 1)],
  ["Expect: 100-continue", port, head("POST", "/v1/blocks", [JSON_TYPE, "expect: 100-continue", ...big])],
  ["upgrade with a length", port, head("GET", "/v1/events", ["connection: upgrade", "upgrade: websocket", "sec-websocket-version: 13", "sec-websocket-key: dGhlIHNhbXBsZSBub25jZQ==", ...big])],
  ["old app, closed route", strict.port, head("POST", "/v1/friend-requests", [JSON_TYPE, ...big])],
  ["old app, report", strict.port, head("POST", "/v1/reports", [JSON_TYPE, ...big])],
  ["new app, closed route", strict.port, head("POST", "/v1/friend-requests", [JSON_TYPE, "client-version: 9.0.0",...big])],
];
if (mode === "all") for (const [name, to, bytes] of other) {
  const { status, body, head: got, closedMs } = await raw(to, bytes);
  console.log("other:", name, status, JSON.stringify(body.slice(0, 60)), `connection=${/connection: (\S+)/i.exec(got)?.[1] ?? "-"}`, closedMs === null ? "stays open" : "closed");
}

// The connection: how much more is taken after the refusal, and when it is closed.
const more = Buffer.alloc(65_536, 0x20);
if (mode === "all") for (const [name, bytes, extra] of [
  ["length 1 GiB, keeps sending", head("POST", "/v1/reports", [JSON_TYPE, "content-length: 1073741824"]), more],
  ["chunked, keeps sending", head("POST", "/v1/reports", [JSON_TYPE, "transfer-encoding: chunked"]), Buffer.from(chunk(" ".repeat(65_536)))],
  ["length, then silent", head("POST", "/v1/reports", [JSON_TYPE, "content-length: 20000"]), undefined],
  ["chunked, then silent", head("POST", "/v1/reports", [JSON_TYPE, "transfer-encoding: chunked"]) + chunk(filler(LIMIT + 1)), undefined],
  ["second request behind it", head("POST", "/v1/reports", [JSON_TYPE, ...big]) + filler(LIMIT + 1) + head("GET", "/v1/catalog", []), undefined],
] as const) {
  const seen = await raw(port, bytes, extra, 3_000);
  console.log("connection:", name, seen.status || "no answer read", `closed after ${seen.closedMs?.toFixed(0) ?? "NEVER"} ms`,
    `client wrote ${seen.taken} bytes`, `answers ${seen.head.length ? (seen.head + seen.body).split("HTTP/1.1").length - 1 : 0}`);
}

// An ordinary client that sends all of it: does it hear the 413, or only a broken connection?
if (mode === "all") for (const size of [LIMIT + 1, 65_536, 262_144, 1_048_576, 8_388_608]) {
  const heard: Record<string, number> = {};
  for (let round = 0; round < 25; round++) {
    let word: string;
    try {
      const reply = await fetch(`http://127.0.0.1:${port}/v1/reports`, { method: "POST", headers: { "content-type": "application/json" }, body: filler(size) });
      word = `${reply.status} ${await reply.text()}`;
    } catch (error) { word = `error ${String((error as { cause?: { code?: string } }).cause?.code)}`; }
    heard[word] = (heard[word] ?? 0) + 1;
  }
  console.log("fetch", size, JSON.stringify(heard));
}
await sleep(100);
const large = lines.filter((line) => line.includes("413"));
console.log("log lines at 413:", large.length, "keys", [...new Set(large.flatMap((line) => Object.keys(JSON.parse(line) as object)))].join(","),
  "| error words", [...new Set(large.map((line) => (JSON.parse(line) as { error: string }).error))].join(","), "| any line with the body:", lines.some((line) => line.includes(MARK)));

// Replies under the limit.
const parity: string[] = [];
const bodies: [string, string[], string][] = [
  ["empty, no type", [], ""], ["empty json", [JSON_TYPE, "content-length: 0"], ""],
  ["broken json", [JSON_TYPE, "content-length: 1"], "{"], ["null", [JSON_TYPE, "content-length: 4"], "null"],
  ["object", [JSON_TYPE, "content-length: 2"], "{}"], ["text", ["content-type: text/plain", "content-length: 2"], "hi"],
  ["xml", ["content-type: application/xml", "content-length: 2"], "hi"], ["proto", [JSON_TYPE, "content-length: 16"], '{"__proto__": 1 }'],
  ["bad length", [JSON_TYPE, "content-length: x"], ""], ["chunked object", [JSON_TYPE, "transfer-encoding: chunked"], "2\r\n{}\r\n0\r\n\r\n"],
];
if (mode !== "routes") for (const { method, url } of [...withBody,{ method: "POST", url: "/v1/nothing" }]) {
  const got = await Promise.all(bodies.map(([, headers, body]) => raw(port, head(method, path(url), headers) + body, undefined, 20)));
  got.forEach((seen, index) => parity.push(`parity ${method} ${url} ${bodies[index]![0]}: ${seen.status} ${seen.body} ${/connection: \S+/i.exec(seen.head)?.[0] ?? ""}`));
}
console.log("parity lines", parity.length, "sha256", createHash("sha256").update(`${parity.join("\n")}\n`).digest("hex"));
await app.close();
await strict.app.close();
await db.close();

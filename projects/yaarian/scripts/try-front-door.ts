// Tries the front door of infra/server/front-door on this computer, in front of the server set and of a stand-in for
// the server, and says what holds (T-051 H3b). Downloads nothing, and the door asks nobody outside for a certificate.
// Usage: npx tsx scripts/try-front-door.ts <image of the server>
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders, type IncomingMessage, request as httpRequest } from "node:http";
import { connect as http2Connect } from "node:http2";
import { request as httpsRequest } from "node:https";
import { connect as tcpConnect, type Socket } from "node:net";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { connect as tlsConnect, type TLSSocket } from "node:tls";
import { fileURLToPath } from "node:url";

import { findMarks, type Mark } from "./server-logs-search.js";
import {
  check, exec, type Options, needImage, port as serverPort, prepare, readyzBecomes, run, secrets, set, staff, stopping,
} from "./server-set.js";

needImage("usage: npx tsx scripts/try-front-door.ts <image>");

const at = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const DOOR = at("../infra/server/front-door/docker-compose.yml");
const DOMAIN = "door.test";
// Not the address the door and the server use: a log can tell the caller from them.
const CALLER = "127.0.0.9";
const MIB = 1024 * 1024;
const PROTOCOL = "yaarian.v1";

const freePort = (): Promise<number> => new Promise((resolve) => {
  const server = createServer().listen(0, "127.0.0.1", () => {
    const { port } = server.address() as { port: number };
    server.close(() => resolve(port));
  });
});
const [httpPort, httpsPort] = [await freePort(), await freePort()];
const HOST = `${DOMAIN}:${httpsPort}`;

// The stand-in for the server: it keeps what reached it.
type Seen = { method: string; url: string; raw: string[]; bytes: number; whole: boolean; socket: Socket };
const seen: Seen[] = [];
const used = new WeakSet<Socket>();
const stand = createServer({ maxHeaderSize: 64 * 1024 }, (request: IncomingMessage, response) => {
  const { socket, method = "", url = "" } = request;
  const one: Seen = { method, url, raw: request.rawHeaders, bytes: 0, whole: false, socket };
  seen.push(one);
  const again = used.has(socket);
  used.add(socket);
  request.on("data", (chunk: Buffer) => { one.bytes += chunk.length; });
  request.on("error", () => undefined);
  request.on("end", () => {
    one.whole = true;
    // The connection is cut before any answer: always, or when it has served before.
    if (url === "/v1/cut" || (url === "/v1/cut-used" && again)) return void socket.destroy();
    response.writeHead(url === "/v1/kept" ? 418 : 200, { "Cache-Control": "no-store", "Existing-Account": "true",
      "X-Stand-In": ["one", "two"], "Content-Type": "application/json" });
    response.end('{"stand":"in"}');
  });
});

const door = `yaarian-door-try-${randomBytes(4).toString("hex")}`;
const data = at("../../../data");
mkdirSync(data, { recursive: true });
const scratch = mkdtempSync(join(data, "front-door-try-"));
const settings = join(scratch, "door.env");
const override = join(scratch, "memory.yml");
// The certificates lie in memory, so that no volume is made and none has to be removed.
writeFileSync(override, `services:
  door:
    volumes: !override
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - type: tmpfs
        target: /data
volumes: !reset {}
`);
const doorSet = (args: string[], options: Options = {}) =>
  exec("docker", ["compose", "-p", door, "--env-file", settings, "-f", DOOR, "-f", override, ...args],
    { ...options, env: { DOOR_PULL_POLICY: "never", ...options.env } });

function writeSettings(backend: number): void {
  const values = { DOOR_DOMAIN: DOMAIN, DOOR_SERVER_PORT: String(backend), DOOR_BIND: "127.0.0.1",
    DOOR_HTTP_PORT: String(httpPort), DOOR_HTTPS_PORT: String(httpsPort), DOOR_TLS: "tls internal" };
  const example = readFileSync(at("../infra/server/front-door/door.env.example"), "utf8");
  writeFileSync(settings, Object.entries(values)
    .reduce((text, [name, value]) => text.replace(new RegExp(`^${name}=.*$`, "m"), `${name}=${value}`), example));
}

// Runs also after a failure and after the signal handler of server-set.ts. Never with the option that removes volumes.
process.on("exit", () => {
  const docker = (args: string[]): string => {
    try {
      return execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    } catch {
      return "not answered";
    }
  };
  docker(["compose", "-p", door, "down", "--remove-orphans", "--timeout", "20"]);
  const filter = ["--filter", `label=com.docker.compose.project=${door}`];
  const left = [["ps", "-a", "-q"], ["network", "ls", "-q"], ["volume", "ls", "-q"]].map((what) => docker([...what, ...filter]))
    .join("");
  if (left === "") return rmSync(scratch, { recursive: true, force: true });
  console.error(`FAIL cleanup: something may be left: docker compose -p ${door} down --remove-orphans`);
  process.exitCode = 1;
});

let ca = "";
const logs: { read: boolean; text: string }[] = [];
const containerId = async (): Promise<string> => (await doorSet(["ps", "-a", "-q", "door"])).out.trim();
// Read means: the container was found, `docker logs` ended with 0, and the door's start line is in the text.
const keepLog = async (): Promise<void> => {
  const id = await containerId();
  const { code, out } = await exec("docker", ["logs", id]);
  logs.push({ read: id !== "" && code === 0 && out.includes("serving initial configuration"), text: out });
};

type Reply = { status: number; headers: IncomingHttpHeaders; body: string; ms: number };
type Send = { method?: string; headers?: Record<string, string | string[]>; body?: string | Buffer; chunked?: boolean;
  plain?: number; name?: string };

// One request on a connection of its own, the path written as given. Status 0: no answer came.
function send(path: string, { method = "GET", headers, body, chunked, plain, name = DOMAIN }: Send = {}): Promise<Reply> {
  const start = Date.now();
  return new Promise((resolve) => {
    const none = () => resolve({ status: 0, headers: {}, body: "", ms: Date.now() - start });
    const options = { host: "127.0.0.1", port: plain ?? httpsPort, path, method, localAddress: CALLER, agent: false as const,
      // For a name that is not ours the certificate is not looked at: what the door itself does is what is asked.
      timeout: 40_000, ca, servername: name, rejectUnauthorized: name === DOMAIN,
      headers: { Host: HOST, ...(body === undefined || chunked ? {} : { "Content-Length": String(Buffer.byteLength(body)) }),
        ...headers } };
    const answered = (response: IncomingMessage) => {
      let text = "";
      response.on("data", (chunk) => { text += chunk; });
      response.on("error", none);
      response.on("end", () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body: text,
        ms: Date.now() - start }));
    };
    const request = plain === undefined ? httpsRequest(options, answered) : httpRequest(options, answered);
    request.on("timeout", () => request.destroy());
    // An answer may come before the body is out: the write then fails, and the answer still stands.
    request.on("error", () => setTimeout(none, 500));
    if (chunked && body !== undefined) {
      request.write(body);
      request.end();
    } else request.end(body);
  });
}

// TLS to the door from the caller's address.
const secure = (protocols?: string[], ready?: () => void, name = DOMAIN): TLSSocket => tlsConnect({
  socket: tcpConnect({ host: "127.0.0.1", port: httpsPort, localAddress: CALLER }), ca, servername: name,
  rejectUnauthorized: name === DOMAIN, ...(protocols ? { ALPNProtocols: protocols } : {}) }, ready);

// The same over HTTP/2. `open`: the door's settings arrived. `fault`: what went wrong, as it happened.
type Reply2 = Reply & { open: boolean; fault: string };
const send2 = (path: string, more: Record<string, string> = {}): Promise<Reply2> => new Promise((resolve) => {
  const session = http2Connect(`https://${HOST}`, { createConnection: () => secure(["h2"]) });
  let open = false;
  const faults: string[] = [];
  let headers: IncomingHttpHeaders = {};
  let body = "";
  const done = () => {
    session.destroy();
    resolve({ status: Number(headers[":status"] ?? 0), headers, body, ms: 0, open, fault: faults.join(", ") });
  };
  // A GOAWAY may be told after the stream's own error: it is waited for.
  const failed = (what: string) => { headers = {}; faults.push(what); setTimeout(done, 300); };
  session.on("remoteSettings", () => { open = true; });
  session.on("goaway", (code: number) => { faults.push(`goaway ${code}`); });
  session.on("error", (error: NodeJS.ErrnoException) => failed(`session ${error.code}`));
  const stream = session.request({ ":path": path, ...more });
  stream.on("response", (got) => { headers = got; });
  stream.on("data", (chunk) => { body += chunk; });
  stream.on("error", (error: NodeJS.ErrnoException) => failed(`stream ${error.code}`));
  stream.on("end", () => headers[":status"] ? done() : failed("stream ended"));
  stream.end();
});

// Writes `first` on a TLS connection and says after how long the door closed it.
function closedAfter(first: string, more?: string): Promise<number> {
  return new Promise((resolve) => {
    const start = Date.now();
    const socket: TLSSocket = secure(undefined, () => { socket.write(first); if (more) socket.write(more); });
    const give = setTimeout(() => socket.destroy(), 90_000);
    socket.on("data", () => undefined);
    socket.on("error", () => undefined);
    socket.on("close", () => { clearTimeout(give); resolve((Date.now() - start) / 1_000); });
  });
}

const empty = (reply: Reply): boolean => reply.body === "" && !reply.headers.server && !reply.headers.via;
const statuses = (replies: Reply[]): string => replies.map((one) => one.status).join(" ");

async function startDoor(backend: number): Promise<boolean> {
  writeSettings(backend);
  const up = await doorSet(["up", "-d", "--force-recreate", "--pull", "never"]);
  for (let tries = 0; up.code === 0 && tries < 30 && !stopping; tries += 1) {
    const root = await doorSet(["exec", "-T", "door", "cat", "/data/caddy/pki/authorities/local/root.crt"]);
    ca = root.code === 0 ? root.out : "";
    if (ca && (await send("/")).status === 404) return true;
    await sleep(1_000);
  }
  if (!stopping) await check("the door starts", async () => [false, (await doorSet(["logs", "--tail", "5"])).out]);
  return false;
}

// Asked before any door runs: a door that could ask outside for a certificate is never started.
async function certificates(): Promise<boolean> {
  writeSettings(serverPort);
  type Policy = { subjects?: string[]; issuers?: { module: string }[] };
  type Adapted = { apps?: { tls?: { automation?: { policies?: Policy[] } } } };
  const adapt = async (env: Record<string, string> = {}) => {
    const { out } = await doorSet(["run", "--rm", "--no-deps", "-T", "door", "caddy", "adapt", "--adapter", "caddyfile",
      "--config", "/etc/caddy/Caddyfile"], { env });
    const json = out.split("\n").find((row) => row.startsWith("{") && row.includes('"apps":')) ?? "{}";
    return { text: json, config: JSON.parse(json) as Adapted };
  };
  let safe = false;
  await check("the try-out's door makes its own certificate and asks nobody", async () => {
    const policies = (await adapt()).config.apps?.tls?.automation?.policies ?? [];
    // A policy for no name in particular is never used: certificates are asked for names only, and ours is the one name.
    const named = policies.filter((one) => one.subjects !== undefined || one.issuers !== undefined);
    const issuers = named.flatMap((one) => one.issuers?.map((issuer) => issuer.module) ?? ["the public ones"]);
    const names = named.flatMap((one) => one.subjects ?? ["any name"]);
    safe = names.join() === DOMAIN && issuers.join() === "internal";
    return [safe, `names: ${names.join(" ") || "none"}, issuers: ${issuers.join(" ") || "none"}`];
  });
  await check("the real settings are read, with no e-mail address", async () => {
    const { text, config } = await adapt({ DOOR_TLS: "", DOOR_DOMAIN: "api.example.invalid", DOOR_HTTP_PORT: "80",
      DOOR_HTTPS_PORT: "443", DOOR_BIND: "0.0.0.0" });
    const ok = config.apps !== undefined && !text.includes('"email"') && !text.includes('"internal"');
    return [ok, ok ? "adapted, no e-mail, no certificate of its own" : text.slice(0, 200)];
  });
  return safe;
}

// Every way of writing that must not reach the server.
const forbidden = (): [string, Send?][] => [
  ["/"], ["/readyz"], ["/health"], ["/internal/livekit", { method: "POST" }], ["//readyz"], ["//v1/catalog"], ["/v1"],
  ["/v1/../readyz"], ["/v1/%2e%2e/readyz"], ["/v1/..%2freadyz"], ["/v1/%2E%2E%2Freadyz"], ["/v1/./catalog"], ["/v1//catalog"],
  ["/%72eadyz"], ["/V1/../internal/livekit"], ["/V1/catalog"], ["/v1/..\\readyz"], ["/healthz/"],
  ["/healthz", { method: "POST" }], [`https://${HOST}/readyz`], [`https://${HOST}/v1/../readyz`],
  ["http://127.0.0.1/v1/catalog"], ["/v1/catalog", { headers: { Host: "other.test" } }],
];

const DROPPED = {
  "X-Forwarded-For": "192.0.2.7", "X-Forwarded-Proto": "http", "X-Forwarded-Host": "other.test", "X-Forwarded-Port": "1",
  Forwarded: "for=192.0.2.8", "X-Real-IP": "192.0.2.9", Via: "1.1 elsewhere",
};
const KEPT = {
  Authorization: "Bearer made-up", "Client-Version": ["1.0.0", "2.0.0"], "Invitation-Code": "made-up-code",
  "Close-Account": "made-up-close", "Consent-Writer": "made-up-writer", Accept: "application/json",
  "Content-Type": "application/json", "User-Agent": "made-up-agent", "X-Own": "made-up-own", "Accept-Language": "ur",
};
// Name and value of each header line, without what belongs to one connection only.
const pairs = (raw: string[]): string[] => raw.flatMap((name, index) => index % 2 ? [] : [`${name.toLowerCase()}: ${raw[index + 1]}`])
  .filter((one) => !one.startsWith("connection:")).sort();

async function passing(): Promise<void> {
  await check("every forbidden way of writing gets the door's empty 404", async () => {
    const all = forbidden();
    const replies: Reply[] = [];
    for (const [path, more] of all) replies.push(await send(path, more));
    replies.push(await send2("/readyz"), await send2("/v1/%2e%2e/readyz"));
    const wrong = replies.flatMap((reply, index) =>
      reply.status === 404 && empty(reply) ? [] : [`${all[index]?.[0] ?? "HTTP/2"} got ${reply.status}`]);
    return [wrong.length === 0, wrong.join(", ") || `${replies.length} refused`];
  });
  await check("the stand-in saw none of them", async () =>
    [seen.length === 0, seen.map((one) => `${one.method} ${one.url}`).join(", ") || "nothing reached it"]);
  await check("allowed paths pass, over HTTP/1.1 and HTTP/2, as written", async () => {
    seen.length = 0;
    const replies = [await send("/v1/catalog?q=a%20b&q=..//"), await send("/healthz"),
      await send(`https://${HOST}/v1/profiles/acct_A-b_9`), await send2("/v1/catalog")];
    const urls = seen.map((one) => one.url).join(" ");
    return [replies.every((one) => one.status === 200 && !one.headers.server && !one.headers.via)
      && urls === "/v1/catalog?q=a%20b&q=..// /healthz /v1/profiles/acct_A-b_9 /v1/catalog", `${statuses(replies)}: ${urls}`];
  });
  await check("the server gets the caller's headers, less those that name an address or a way", async () => {
    seen.length = 0;
    await send("/v1/reports", { method: "POST", body: '{"a":1}', headers: { ...KEPT, ...DROPPED } });
    const wanted = pairs(Object.entries({ Host: HOST, "Content-Length": "7", ...KEPT })
      .flatMap(([name, value]) => [value].flat().flatMap((one) => [name, one])));
    const got = pairs(seen[0]?.raw ?? []);
    const missing = wanted.filter((one) => !got.includes(one));
    const added = got.filter((one) => !wanted.includes(one));
    return [missing.length === 0 && added.length === 0 && got.length === wanted.length && seen[0]?.bytes === 7,
      `missing: ${missing.join(", ") || "none"}; added: ${added.join(", ") || "none"}; body ${seen[0]?.bytes} bytes`];
  });
  await check("the answer comes back with its status, body and headers", async () => {
    const reply = await send("/v1/kept");
    const { headers } = reply;
    const kept = [headers["cache-control"], headers["existing-account"], headers["x-stand-in"], headers["content-type"]];
    return [reply.status === 418 && reply.body === '{"stand":"in"}' && kept.join("|") === "no-store|true|one, two|application/json"
      && !headers.server && !headers.via && !headers["content-encoding"], `${reply.status} ${kept.join("|")} ${reply.body}`];
  });
  await check("a request with a body, cut off before the answer, arrives once", async () => {
    seen.length = 0;
    const reply = await send("/v1/cut", { method: "POST", body: "once" });
    await sleep(1_000);
    return [reply.status === 502 && empty(reply) && seen.length === 1, `${reply.status}, arrived ${seen.length} times`];
  });
  await check("a GET cut off before the answer arrives once", async () => {
    seen.length = 0;
    const reply = await send("/v1/cut");
    await sleep(1_000);
    return [reply.status === 502 && seen.length === 1, `${reply.status}, arrived ${seen.length} times`];
  });
  await check("no connection to the server is used twice or left lying", async () => {
    seen.length = 0;
    const replies = [await send("/v1/cut-used"), await send("/v1/cut-used")];
    await sleep(1_000);
    const open = await new Promise<number>((resolve) => stand.getConnections((_, count) => resolve(count)));
    return [seen.length === 2 && seen[0]!.socket !== seen[1]!.socket && open === 0
      && replies.every((one) => one.status === 200), `${statuses(replies)}, arrived ${seen.length} times, ${open} left open`];
  });
  // Asked here, where the stand-in counts what reaches the server.
  await check("port 80 redirects and passes nothing on", async () => {
    seen.length = 0;
    const [ours, other] = [await send("/v1/catalog?q=1", { plain: httpPort }),
      await send("/v1/catalog", { plain: httpPort, headers: { Host: "other.test" } })];
    await sleep(1_000);
    return [ours.status === 308 && ours.headers.location === `https://${HOST}/v1/catalog?q=1` && empty(ours)
      && other.status === 404 && empty(other) && seen.length === 0,
      `${ours.status} to ${ours.headers.location}, another name ${other.status}, ${seen.length} reached the server`];
  });
}

async function limits(): Promise<void> {
  await check("request headers: 16 KiB at most", async () => {
    seen.length = 0;
    const [under, over] = [await send("/v1/a", { headers: { "X-Own": "a".repeat(15_000) } }),
      await send("/v1/b", { headers: { "X-Own": "a".repeat(17_000) } })];
    return [under.status === 200 && over.status === 431 && seen.length === 1,
      `15 000 bytes ${under.status}, 17 000 bytes ${over.status}, ${seen.length} reached the server`];
  });
  await check("request headers over HTTP/2: less, about 12 KiB", async () => {
    seen.length = 0;
    const [under, over] = [await send2("/v1/c", { "x-own": "a".repeat(11_000) }),
      await send2("/v1/d", { "x-own": "a".repeat(14_000) })];
    // Code 9 (COMPRESSION_ERROR) is how the door ends a session over a header far too large.
    return [under.status === 200 && over.status === 0 && over.open && over.fault.split(", ").includes("goaway 9")
      && seen.length === 1 && seen[0]?.url === "/v1/c",
      `11 000 bytes ${under.status}, 14 000 bytes ${over.status || over.fault || "no answer"}, `
      + `${over.open ? "session was open" : "session never opened"}, reached: ${seen.map((one) => one.url).join(" ")}`];
  });
  await check("a body over 1 MiB is stopped", async () => {
    seen.length = 0;
    const under = await send("/v1/a", { method: "POST", body: Buffer.alloc(MIB - 100), chunked: true });
    const over = await send("/v1/b", { method: "POST", body: Buffer.alloc(2 * MIB), chunked: true });
    await sleep(1_000);
    const got = seen.find((one) => one.url === "/v1/b")?.bytes ?? 0;
    return [under.status === 200 && seen[0]?.bytes === MIB - 100 && over.status === 413 && got <= MIB,
      `under ${under.status}, over ${over.status} with ${got} bytes passed on`];
  });
  const head = `GET /v1/a HTTP/1.1\r\nHost: ${HOST}\r\n`;
  seen.length = 0;
  const [header, body, idle] = await Promise.all([closedAfter(head),
    closedAfter(`POST /v1/slow HTTP/1.1\r\nHost: ${HOST}\r\nContent-Length: 100\r\n\r\n`, "a"), closedAfter(`${head}\r\n`)]);
  await check("slow headers are cut after 10 s", async () => [header > 8 && header < 15, `closed after ${header} s`]);
  await check("a slow body is cut after 30 s", async () => {
    const got = seen.find((one) => one.url === "/v1/slow");
    return [body > 28 && body < 36 && got?.whole !== true, `closed after ${body} s, ${got?.whole ? "arrived whole" : "never whole"}`];
  });
  await check("an idle connection of a phone is closed after 60 s", async () =>
    [idle > 57 && idle < 68, `closed after ${idle} s`]);
}

type Person = { key: string; id: string };
const json = (method: string, path: string, key: string, body?: unknown, more: Record<string, string> = {}): Promise<Reply> =>
  send(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }), headers: { "Client-Version": "1.0.0",
    ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    ...more } });

// An invitation code from the staff command, then a real sign-up through the door.
async function signUp(): Promise<Person> {
  const { out } = await staff([{ once: "q leave", send: "3\r" }, { once: "(yes/no) ", send: "no\r" },
    { once: "Type new to do it", send: "new\r" }, { once: "written it down: ", send: "\r" }, { once: "q leave", send: "q\r" }]);
  const code = /Invitation code \(valid \d+ days\):\s*([0-9A-Z -]+)/.exec(out)?.[1]?.replace(/[^0-9A-Z]/g, "") ?? "";
  secrets.push(...(code ? [code] : []));
  const made = await json("POST", "/v1/accounts", "", { installId: randomUUID(), clientVersion: "1.0.0",
    // Letters only: digits in a handle could be taken for a phone number.
    handle: `zq${[...randomBytes(10)].map((byte) => String.fromCharCode(97 + byte % 26)).join("")}`, declaredAdult: true,
    acceptedTermsVersion: "2026-12-16" },
  { "Invitation-Code": code });
  if (made.status !== 201) throw new Error(`sign-up: status ${made.status}`);
  const { sessionToken, accountId } = JSON.parse(made.body) as { sessionToken: string; accountId: string };
  secrets.push(sessionToken);
  return { key: sessionToken, id: accountId };
}

// The event channel by hand: it needs our own certificate authority and the caller's address.
async function events(key: string): Promise<{ protocol: string; socket: Socket; frames: () => Buffer[] }> {
  return new Promise((resolve, reject) => {
    const request = httpsRequest({ host: "127.0.0.1", port: httpsPort, path: "/v1/events", localAddress: CALLER, agent: false,
      ca, servername: DOMAIN, headers: { Host: HOST, Connection: "Upgrade", Upgrade: "websocket", "Sec-WebSocket-Version": "13",
        "Sec-WebSocket-Key": randomBytes(16).toString("base64"), "Sec-WebSocket-Protocol": `${PROTOCOL}, ${key}` } });
    const got: Buffer[] = [];
    request.on("upgrade", (response, socket: TLSSocket, first: Buffer) => {
      if (first.length > 0) got.push(first);
      socket.on("data", (chunk: Buffer) => got.push(chunk));
      socket.on("error", () => undefined);
      resolve({ protocol: String(response.headers["sec-websocket-protocol"]), socket, frames: () => got });
    });
    request.on("response", (response) => reject(new Error(`no upgrade: ${response.statusCode}`)));
    request.on("error", () => reject(new Error("the WebSocket did not open")));
    request.end();
  });
}

// The server's whole messages in the bytes so far. Control frames, a ping among them, are not messages.
function messages(chunks: Buffer[]): string[] {
  const bytes = Buffer.concat(chunks);
  const whole: string[] = [];
  let parts: Buffer[] = [];
  for (let at = 0; at + 2 <= bytes.length;) {
    const [first, short] = [bytes[at]!, bytes[at + 1]! & 0x7f];
    const head = short === 126 ? 4 : short === 127 ? 10 : 2;
    if (at + head > bytes.length) break;
    const length = short === 126 ? bytes.readUInt16BE(at + 2) : short === 127 ? Number(bytes.readBigUInt64BE(at + 2)) : short;
    const end = at + head + length;
    if (end > bytes.length) break;
    if ((first & 0x08) === 0) {
      parts.push(bytes.subarray(at + head, end));
      if (first & 0x80) {
        whole.push(Buffer.concat(parts).toString("utf8"));
        parts = [];
      }
    }
    at = end;
  }
  return whole;
}

// The headers of an answer that must be the same through the door and without it.
const same = (reply: Reply): string => JSON.stringify([reply.status, reply.body, Object.entries(reply.headers)
  .filter(([name]) => !["date", "connection", "keep-alive"].includes(name)).sort()]);

async function withServer(): Promise<void> {
  await check("the server's answers come through unchanged", async () => {
    const version = { "Client-Version": "1.0.0" };
    const cases: [string, Send, number][] = [
      ["/healthz", {}, 200], ["/v1/catalog", { headers: version }, 200], ["/v1/friendships", { headers: version }, 401],
      ["/v1/catalog", { headers: { "Client-Version": ["1.0.0", "1.0.0"] } }, 403], ["/v1/nothing", { headers: version }, 404],
      ["/v1/reports", { method: "POST", body: "a".repeat(20_000), headers: { ...version, "Content-Type": "application/json" } }, 413],
    ];
    const wrong: string[] = [];
    const got: number[] = [];
    let again = 0;
    for (const [path, more, status] of cases) {
      let through = await send(path, more);
      // A refused body can come as an empty 502 (README): that one case is asked again, at most twice.
      while (status === 413 && again < 2 && through.status === 502 && empty(through)) {
        again += 1;
        through = await send(path, more);
      }
      const direct = await send(path, { ...more, plain: serverPort });
      got.push(through.status);
      if (through.status !== status || same(through) !== same(direct)) wrong.push(`${path}: ${through.status}, direct ${direct.status}`);
    }
    const asked = again ? `; the refused body asked again ${again}x after an empty 502` : "";
    return [wrong.length === 0, (wrong.join("; ") || got.join(" ")) + asked];
  });
  let pair: Person[] = [];
  await check("a real sign-up and profile", async () => {
    pair = [await signUp(), await signUp()];
    const profile = { interests: ["chess"], languages: ["en"] };
    const written = await json("PUT", "/v1/me/profile", pair[0]!.key, profile);
    const read = await json("GET", "/v1/me/profile", pair[0]!.key);
    return [written.status === 200 && read.status === 200 && read.body.includes("chess"),
      `two sign-ups 201, profile written ${written.status}, read ${read.status}`];
  });
  await check("the event channel: subprotocol chosen, open through 70 s of silence, then an event", async () => {
    const [a, b] = pair;
    if (!a || !b) return [false, "no two accounts"];
    const channel = await events(b.key);
    try {
      await sleep(70_000);
      // Only a message that came whole after this moment can be the event of the request below.
      const before = messages(channel.frames()).length;
      const asked = await json("POST", "/v1/friend-requests", a.key, { to: b.id, introPromptId: "say_salaam" });
      const { id } = JSON.parse(asked.body || "{}") as { id?: unknown };
      const ours = (text: string): boolean => {
        const event = JSON.parse(text) as { type?: string; request?: { id?: string } };
        return typeof id === "string" && id !== "" && event.type === "friend.request.received" && event.request?.id === id;
      };
      let arrived = false;
      for (let tries = 0; !arrived && tries < 100; tries += 1) {
        await sleep(100);
        arrived = messages(channel.frames()).slice(before).some(ours);
      }
      const open = !channel.socket.destroyed && !channel.socket.readableEnded;
      return [channel.protocol === PROTOCOL && open && asked.status === 201 && arrived,
        `protocol ${channel.protocol}, ${open ? "still open" : "closed"}, request ${asked.status}, its event `
        + `${arrived ? "arrived" : "did not arrive"}`];
    } finally {
      channel.socket.destroy();
    }
  });
}

const marks: Mark[] = [{ kind: "caller's address", value: CALLER }];
const mark = (kind: string): string => {
  const value = `mk${randomBytes(12).toString("hex")}`;
  marks.push({ kind, value });
  return value;
};

// A ClientHello written by hand, as small as it can be, offering acme-tls/1 only: Node sends no name of 5,000 letters.
function hello(name: string): Buffer {
  const u16 = (value: number): Buffer => Buffer.from([value >> 8, value & 0xff]);
  const sized = (...parts: Buffer[]): Buffer => Buffer.concat([u16(Buffer.concat(parts).length), ...parts]);
  const extension = (type: number, content: Buffer): Buffer => Buffer.concat([u16(type), sized(content)]);
  const extensions = sized(
    extension(0, sized(Buffer.from([0]), sized(Buffer.from(name)))), // the server name
    extension(10, sized(u16(0x001d))), // key groups
    extension(13, sized(u16(0x0403), u16(0x0804))), // signature algorithms
    extension(16, sized(Buffer.from([10]), Buffer.from("acme-tls/1"))),
  );
  // TLS 1.2, no session, one cipher suite, no compression.
  const body = Buffer.concat([u16(0x0303), randomBytes(32), Buffer.from([0]), sized(u16(0xc02b)), Buffer.from([1, 0]),
    extensions]);
  // A handshake record holding one ClientHello.
  return Buffer.concat([Buffer.from([0x16, 0x03, 0x01]), sized(Buffer.from([1, 0]), u16(body.length), body)]);
}

// Plain HTTP on the HTTPS port, a handshake that is cut off, and a name that is not ours.
async function brokenTls(): Promise<string> {
  const plain = await send(`/v1/${mark("path")}`, { plain: httpsPort, headers: { Authorization: mark("authorization") } });
  await new Promise<void>((resolve) => {
    const socket = tcpConnect({ host: "127.0.0.1", port: httpsPort, localAddress: CALLER }, () => {
      socket.write(Buffer.from([0x16, 0x03, 0x01, 0x02, 0x00, 0x01]));
      setTimeout(() => { socket.destroy(); resolve(); }, 200);
    });
    socket.on("error", () => resolve());
  });
  const named = await send("/v1/catalog", { name: "other.test" });
  // The handshake of a certificate issuer's challenge: the door writes about it, with our name and with any other,
  // also one that holds a line break, and one too long to be a file's name.
  for (const name of [DOMAIN, mark("server name"), `a\n${mark("name after LF")}`, `a\r\n${mark("name after CRLF")}`]) {
    await new Promise<void>((resolve) => {
      const socket: TLSSocket = secure(["acme-tls/1"], () => socket.destroy(), name);
      socket.setTimeout(10_000, () => socket.destroy());
      socket.on("error", () => undefined);
      socket.on("close", () => resolve());
    });
  }
  const long = `${"a".repeat(2_500)}${mark("name of 5,000 letters")}`.padEnd(5_000, "a");
  await new Promise<void>((resolve) => {
    const socket = tcpConnect({ host: "127.0.0.1", port: httpsPort, localAddress: CALLER }, () => socket.write(hello(long)));
    socket.setTimeout(10_000, () => socket.destroy());
    socket.on("data", () => socket.destroy());
    socket.on("error", () => undefined);
    socket.on("close", () => resolve());
  });
  return `plain HTTP got ${plain.status}, wrong server name got ${named.status}`;
}

async function outage(): Promise<void> {
  const id = await containerId();
  const started = async () => (await exec("docker", ["inspect", "--format", "{{.State.StartedAt}}", id])).out.trim();
  const before = await started();
  await set(["stop", "backend"]);
  await check("server stopped: an empty 502 at once", async () => {
    const reply = await send("/v1/catalog");
    return [reply.status === 502 && empty(reply) && reply.ms < 1_000, `${reply.status} after ${reply.ms} ms, body "${reply.body}"`];
  });
  await check("broken TLS and another name get nothing of the server", async () => {
    const said = await brokenTls();
    return [said === "plain HTTP got 400, wrong server name got 0", said];
  });
  await check("requests with made-up values, the server away", async () => {
    const key = mark("key in the subprotocol");
    const replies = [
      await send("/v1/events", { headers: { Connection: "Upgrade", Upgrade: "websocket", "Sec-WebSocket-Version": "13",
        "Sec-WebSocket-Key": randomBytes(16).toString("base64"), "Sec-WebSocket-Protocol": `${PROTOCOL}, ${key}` } }),
      await send(`/v1/${mark("path")}?q=${mark("query")}`, { method: "POST", body: mark("body"),
        headers: { Authorization: `Bearer ${mark("authorization")}`, "X-Own": mark("header") } }),
      await send(`/${mark("path")}`), await send(`/v1/a?q=${mark("query")}`, { plain: httpPort }),
    ];
    return [statuses(replies) === "502 502 404 308", statuses(replies)];
  });
  await set(["start", "backend"]);
  await check("server started again: served, the door untouched", async () => {
    const ready = await readyzBecomes(200);
    const reply = await send("/healthz");
    const untouched = before === await started() && id === await containerId();
    return [ready === 200 && reply.status === 200 && untouched,
      `${reply.status}, the door ${untouched ? "not restarted" : "restarted"}`];
  });
}

async function machine(): Promise<void> {
  await check("listens where wanted only: no other port, no UDP, no administration", async () => {
    // With the machine's network, a container's netstat lists all of the machine's sockets but names its own only.
    const { out } = await doorSet(["exec", "-T", "door", "netstat", "-lntup"]);
    const own = out.split("\n").filter((row) => row.includes("caddy")).map((row) => row.split(/\s+/))
      .map((fields) => `${fields[0]} ${fields[3]}`).sort();
    const wanted = [`tcp 127.0.0.1:${httpPort}`, `tcp 127.0.0.1:${httpsPort}`].sort();
    return [own.join() === wanted.join(), own.join(", ") || "nothing"];
  });
  await check("the door's container: read-only, one right, limits", async () => {
    const [{ Config, HostConfig }] = JSON.parse((await exec("docker", ["inspect", await containerId()])).out) as [{
      Config: { User: string }; HostConfig: { ReadonlyRootfs: boolean; CapDrop: string[]; CapAdd: string[];
        SecurityOpt: string[]; Memory: number; RestartPolicy: { Name: string }; LogConfig: { Config: Record<string, string> } };
    }];
    const status = (await doorSet(["exec", "-T", "door", "cat", "/proc/1/status"])).out;
    const [caps, noNew] = ["CapEff", "NoNewPrivs"].map((name) => new RegExp(`^${name}:\\s*(\\w+)`, "m").exec(status)?.[1]);
    const written = await doorSet(["exec", "-T", "door", "touch", "/srv/probe"]);
    const size = HostConfig.LogConfig.Config["max-size"];
    // Capability 10 is NET_BIND_SERVICE.
    const ok = HostConfig.ReadonlyRootfs && written.code !== 0 && HostConfig.CapDrop.join() === "ALL"
      && Number.parseInt(caps ?? "0", 16) === 1 << 10 && noNew === "1" && HostConfig.Memory === 256 * MIB
      && HostConfig.RestartPolicy.Name === "unless-stopped" && size === "10m" && HostConfig.LogConfig.Config["max-file"] === "5";
    return [ok, `read-only ${HostConfig.ReadonlyRootfs}, user ${Config.User || "root"}, capabilities ${caps}, no new `
      + `privileges ${noNew}, memory ${HostConfig.Memory}, ${HostConfig.RestartPolicy.Name}, log ${size}`];
  });
}

async function doorLogs(): Promise<void> {
  await keepLog();
  const text = logs.map((one) => one.text).join("\n");
  // There were two doors, one in front of the stand-in and one in front of the server: both logs, or no "ok".
  const read = logs.filter((one) => one.read).length;
  // The row about a challenge's handshake holds the word "acme" and orders nothing: every other row with it counts.
  const orders = text.split("\n")
    .filter((row) => !row.includes('"msg":"tls-alpn challenge"') && /acme|letsencrypt|zerossl/i.test(row));
  await check("the door's log was read, and it asked nobody for a certificate", async () => [
    read === 2 && orders.length === 0,
    `${read} of 2 doors read, ${text.split("\n").length} lines, ${orders.length} about an order`]);
  marks.push(...secrets.filter((value) => value.length >= 16).map((value) => ({ kind: "real key or code", value })));
  // The rows about the five handshakes of brokenTls() hold no name and cannot be told apart, on purpose: they are
  // counted. Four end with "identifier: -", the one of the name too long for a file with "challenge token file -".
  const rows = text.split("\n").filter((row) => row.includes('"msg":"tls-alpn challenge"'));
  const ending = (end: string): number => rows.filter((row) => row.trimEnd().endsWith(`${end}"}`)).length;
  const [named, long] = [ending("identifier: -"), ending("challenge token file -")];
  const written = named >= 4 && long >= 1;
  await check("the door's log holds no address of the caller, no path, header, body or key", async () => {
    const found = findMarks(marks, [{ container: "door", text }]);
    const missed = read !== 2 ? "not every door's log was read"
      : written ? "" : `rows of the handshakes: ${named} of 4 and ${long} of 1`;
    return [read === 2 && written && found.length === 0,
      found.map((one) => `${one.kind}: ${one.lines} lines`).join(", ") || missed || `${marks.length} values searched`];
  });
}

async function tryDoor(): Promise<void> {
  const up = await set(["up", "-d", "--wait", "--wait-timeout", "120", "--pull", "never"]);
  if (up.code !== 0) throw new Error("the server set did not start");
  if (!await certificates()) return;
  const standPort = await new Promise<number>((resolve) => stand.listen(0, "127.0.0.1", () =>
    resolve((stand.address() as { port: number }).port)));
  try {
    if (!await startDoor(standPort)) return;
    await passing();
    await limits();
    await keepLog();
  } finally {
    stand.closeAllConnections();
    stand.close();
  }
  if (!await startDoor(serverPort)) return;
  await withServer();
  await outage();
  await machine();
  await doorLogs();
}

console.log(`door project ${door}; after a kill -9: docker compose -p ${door} down --remove-orphans`);
await run("front door try-out", async () => {
  if (await prepare()) await tryDoor();
});

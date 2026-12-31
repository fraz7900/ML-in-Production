// One door of my own (project yaarian-door-rev3-o-<pid>) in front of a small stand-in, on ports of 127.0.0.1 below 32768.
// After data/h3b-review2/door.mjs. Nothing outside is asked: the issuer is `tls internal` or a closed port here.
import { spawnSync } from "node:child_process";
import { createServer as createHttp } from "node:http";
import { connect as tcpConnect, createServer } from "node:net";
import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { connect as tlsConnect } from "node:tls";
import { fileURLToPath } from "node:url";

export { sleep };
export const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const DOOR = at("../../projects/yaarian/infra/server/front-door/docker-compose.yml");
export const SHIPPED = at("../../projects/yaarian/infra/server/front-door/Caddyfile");
export const PROJECT = `yaarian-door-rev3-o-${process.pid}`;
export const CALLER = "127.0.0.9";

const free = (port) => new Promise((resolve) => {
  const server = createServer().once("error", () => resolve(false)).listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
});
const lowPort = async () => {
  for (;;) {
    const port = 20_000 + (randomBytes(2).readUInt16BE() % 12_000);
    if (await free(port)) return port;
  }
};
export const httpPort = await lowPort();
export const httpsPort = await lowPort();
const standPort = await lowPort();
// `/v1/broken`: the answer begins and is cut before its end.
const stand = createHttp((request, response) => {
  if (request.url !== "/v1/broken") return void response.end("ok");
  response.writeHead(200, { "Content-Type": "application/json", "Content-Length": "1000" });
  response.write('{"stand":');
  setTimeout(() => response.destroy(), 200);
});
await new Promise((resolve) => stand.listen(standPort, "127.0.0.1", resolve));

let env = {};
export const compose = (args, input) => {
  const got = spawnSync("docker", ["compose", "-p", PROJECT, "-f", DOOR, "-f", at("./sealed.yml"), ...args],
    { env, encoding: "utf8", input });
  return { code: got.status, out: got.stdout, err: got.stderr };
};
export async function start({ caddyfile, tls, domain }) {
  env = { PATH: process.env.PATH, HOME: process.env.HOME, DOOR_PULL_POLICY: "never", DOOR_DOMAIN: domain, DOOR_TLS: tls,
    DOOR_SERVER_PORT: String(standPort), DOOR_BIND: "127.0.0.1", DOOR_HTTP_PORT: String(httpPort),
    DOOR_HTTPS_PORT: String(httpsPort), REVIEW_CADDYFILE: caddyfile };
  const up = compose(["up", "-d", "--force-recreate", "--pull", "never"]);
  if (up.code !== 0) throw new Error(up.err);
  for (let tries = 0; tries < 40; tries += 1) {
    if ((await plain("/", domain)).includes(" 308 ")) return;
    await sleep(500);
  }
  throw new Error(`the door did not start: ${log()}`);
}
let id = "";
export const log = () => {
  id ||= compose(["ps", "-a", "-q", "door"]).out.trim();
  const got = spawnSync("docker", ["logs", id], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (id === "" || got.status !== 0) throw new Error("log not read");
  return got.stdout + got.stderr;
};
export function end() {
  const down = compose(["down", "--remove-orphans", "--timeout", "20"]);
  console.log(`down: exit ${down.code}`);
  stand.close();
  stand.closeAllConnections();
}

const talk = (socket, bytes, ms) => new Promise((resolve) => {
  let got = Buffer.alloc(0);
  const timer = setTimeout(() => socket.destroy(), ms);
  socket.on("data", (chunk) => { got = Buffer.concat([got, chunk]); });
  socket.on("error", () => undefined);
  socket.on("close", () => { clearTimeout(timer); resolve(got); });
  socket.write(bytes);
});
export const tcp = (port) => tcpConnect({ host: "127.0.0.1", port, localAddress: CALLER });
const request = (path, host, more) => Buffer.from(`GET ${path} HTTP/1.1\r\nHost: ${host}\r\n${more}Connection: close\r\n\r\n`, "latin1");

// One request on port 80.
export const plain = async (path, host, more = "") =>
  (await talk(tcp(httpPort), request(path, host, more), 4_000)).toString("latin1").split("\r\n")[0] || "no answer";
// One request over TLS; the certificate is not looked at.
export const over = (path, host, servername, more = "") => new Promise((resolve) => {
  const socket = tlsConnect({ socket: tcp(httpsPort), servername, rejectUnauthorized: false }, async () =>
    resolve((await talk(socket, request(path, host, more), 4_000)).toString("latin1").split("\r\n")[0]));
  socket.on("error", (error) => resolve(error.code ?? "error"));
});

const u16 = (n) => Buffer.from([n >> 8, n & 0xff]);
const with16 = (bytes) => Buffer.concat([u16(bytes.length), bytes]);
const extension = (type, bytes) => Buffer.concat([u16(type), with16(bytes)]);
// A TLS 1.2 client hello, written by hand: any bytes as server name, any list of protocols. Longer than one record
// (16 KiB): it is cut into several.
function hello(name, protocols) {
  const alpn = Buffer.concat(protocols.map((one) => Buffer.concat([Buffer.from([one.length]), Buffer.from(one, "latin1")])));
  const extensions = Buffer.concat([
    extension(0, with16(Buffer.concat([Buffer.from([0]), with16(Buffer.from(name, "latin1"))]))),
    extension(10, with16(Buffer.concat([u16(0x001d), u16(0x0017)]))), extension(11, Buffer.from([1, 0])),
    extension(13, with16(Buffer.concat([0x0403, 0x0804, 0x0401, 0x0503].map(u16)))),
    extension(16, with16(alpn))]);
  const body = Buffer.concat([u16(0x0303), randomBytes(32), Buffer.from([0]),
    with16(Buffer.concat([0xc02b, 0xc02f, 0xc02c, 0xc030].map(u16))), Buffer.from([1, 0]), with16(extensions)]);
  const message = Buffer.concat([Buffer.from([1, body.length >> 16]), u16(body.length & 0xffff), body]);
  const records = [];
  for (let from = 0; from < message.length; from += 16_000) {
    records.push(Buffer.concat([Buffer.from([0x16, 3, 1]), with16(message.subarray(from, from + 16_000))]));
  }
  return Buffer.concat(records);
}
export const shake = async (name, protocols = ["acme-tls/1"]) => {
  const got = await talk(tcp(httpsPort), hello(name, protocols), 1_500);
  if (got.length === 0) return "closed, no bytes";
  return got[0] === 0x15 ? `alert ${got[6]}` : `record ${got[0]}`;
};

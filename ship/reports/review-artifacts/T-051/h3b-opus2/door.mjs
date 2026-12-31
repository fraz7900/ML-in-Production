// One door of my own (project yaarian-door-rev2-o-<pid>) in front of a small stand-in, on free ports of 127.0.0.1.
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
export const PROJECT = `yaarian-door-rev2-o-${process.pid}`;
export const CALLER = "127.0.0.9";

const freePort = () => new Promise((resolve) => {
  const server = createServer().listen(0, "127.0.0.1", () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});
export const httpPort = await freePort();
export const httpsPort = await freePort();
export const arrived = [];
const stand = createHttp((request, response) => { arrived.push(request.url); response.end("ok"); });
await new Promise((resolve) => stand.listen(0, "127.0.0.1", resolve));

let env = {};
export const compose = (args, input, more = {}) => {
  const got = spawnSync("docker", ["compose", "-p", PROJECT, "-f", DOOR, "-f", at("./sealed.yml"), ...args],
    { env: { ...env, ...more }, encoding: "utf8", input });
  return { code: got.status, out: got.stdout, err: got.stderr };
};
export async function start({ caddyfile, tls, domain }) {
  env = { PATH: process.env.PATH, HOME: process.env.HOME, DOOR_PULL_POLICY: "never", DOOR_DOMAIN: domain, DOOR_TLS: tls,
    DOOR_SERVER_PORT: String(stand.address().port), DOOR_BIND: "127.0.0.1", DOOR_HTTP_PORT: String(httpPort),
    DOOR_HTTPS_PORT: String(httpsPort), REVIEW_CADDYFILE: caddyfile };
  const up = compose(["up", "-d", "--force-recreate", "--pull", "never"]);
  if (up.code !== 0) throw new Error(up.err);
  for (let tries = 0; tries < 40; tries += 1) {
    if ((await plain("/", domain)).includes(" 308 ")) return;
    await sleep(500);
  }
  throw new Error(`the door did not start: ${log()}`);
}
export const log = () => {
  const id = compose(["ps", "-a", "-q", "door"]).out.trim();
  const got = spawnSync("docker", ["logs", id], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (got.status !== 0) throw new Error("log not read");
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
const tcp = (port) => tcpConnect({ host: "127.0.0.1", port, localAddress: CALLER });
const request = (path, host, more) => Buffer.from(`GET ${path} HTTP/1.1\r\nHost: ${host}\r\n${more}Connection: close\r\n\r\n`, "latin1");

// One request on port 80.
export const plain = async (path, host, more = "") =>
  (await talk(tcp(httpPort), request(path, host, more), 4_000)).toString("latin1").split("\r\n")[0];
// One request over TLS; the certificate is not looked at.
export const over = (path, host, servername, more = "") => new Promise((resolve) => {
  const socket = tlsConnect({ socket: tcp(httpsPort), servername, rejectUnauthorized: false }, async () =>
    resolve((await talk(socket, request(path, host, more), 4_000)).toString("latin1").split("\r\n")[0]));
  socket.on("error", (error) => resolve(error.code ?? "error"));
});

const u16 = (n) => Buffer.from([n >> 8, n & 0xff]);
const with16 = (bytes) => Buffer.concat([u16(bytes.length), bytes]);
const extension = (type, bytes) => Buffer.concat([u16(type), with16(bytes)]);
// A TLS 1.2 client hello, written by hand: any bytes as server name (undefined: none), any list of protocols.
export function hello(name, protocols) {
  const alpn = Buffer.concat(protocols.map((one) => Buffer.concat([Buffer.from([one.length]), Buffer.from(one, "latin1")])));
  const extensions = Buffer.concat([
    ...(name === undefined ? [] : [extension(0, with16(Buffer.concat([Buffer.from([0]), with16(Buffer.from(name, "latin1"))])))]),
    extension(10, with16(Buffer.concat([u16(0x001d), u16(0x0017)]))), extension(11, Buffer.from([1, 0])),
    extension(13, with16(Buffer.concat([0x0403, 0x0804, 0x0401, 0x0503].map(u16)))),
    ...(protocols.length ? [extension(16, with16(alpn))] : [])]);
  const body = Buffer.concat([u16(0x0303), randomBytes(32), Buffer.from([0]),
    with16(Buffer.concat([0xc02b, 0xc02f, 0xc02c, 0xc030].map(u16))), Buffer.from([1, 0]), with16(extensions)]);
  const message = Buffer.concat([Buffer.from([1, 0]), u16(body.length), body]);
  return Buffer.concat([Buffer.from([0x16, 3, 1]), with16(message)]);
}
export const shake = async (name, protocols) => {
  const got = await talk(tcp(httpsPort), hello(name, protocols), 1_500);
  if (got.length === 0) return "closed, no bytes";
  return got[0] === 0x15 ? `alert ${got[6]}` : `record ${got[0]}`;
};

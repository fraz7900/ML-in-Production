// Review F-T-051 H3b: one door with `tls internal` under the project yaarian-door-rev-o, in front of a raw stand-in.
// No settings file is written: the settings go in as environment of docker compose only.
import { execFileSync, spawnSync } from "node:child_process";
import { createServer, connect as tcpConnect } from "node:net";
import { connect as tlsConnect } from "node:tls";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const DOOR = at("../../projects/yaarian/infra/server/front-door/docker-compose.yml");
const OVERRIDE = at("./memory.yml");
export const PROJECT = `yaarian-door-rev-o-${process.pid}`;
export const DOMAIN = "door.test";
export const CALLER = "127.0.0.9";
export { sleep, at };

const freePort = () => new Promise((resolve) => {
  const server = createServer().listen(0, "127.0.0.1", () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});
export const httpPort = await freePort();
export const httpsPort = await freePort();
export const HOST = `${DOMAIN}:${httpsPort}`;

// What reached the stand-in: the bytes as they came, one entry for each connection.
export const seen = [];
export const answers = new Map();
const stand = createServer((socket) => {
  const one = { text: "", ended: false };
  seen.push(one);
  let answered = false;
  socket.on("error", () => undefined);
  socket.on("close", () => { one.ended = true; });
  socket.on("data", (chunk) => {
    one.text += chunk.toString("latin1");
    const end = one.text.indexOf("\r\n\r\n");
    if (answered || end < 0) return;
    const head = one.text.slice(0, end);
    const body = one.text.slice(end + 4);
    const length = Number(/^content-length: (\d+)/im.exec(head)?.[1] ?? 0);
    const chunked = /^transfer-encoding: chunked/im.test(head);
    if (chunked ? !body.endsWith("0\r\n\r\n") : body.length < length) return;
    answered = true;
    const path = head.split(" ")[1].split("?")[0];
    const give = answers.get(path);
    if (give) return void give(socket, one);
    socket.end("HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok");
  });
});
await new Promise((resolve) => stand.listen(0, "127.0.0.1", resolve));
export const standPort = stand.address().port;

const env = { PATH: process.env.PATH, HOME: process.env.HOME, DOOR_PULL_POLICY: "never", DOOR_DOMAIN: DOMAIN,
  DOOR_SERVER_PORT: String(standPort), DOOR_BIND: "127.0.0.1", DOOR_HTTP_PORT: String(httpPort),
  DOOR_HTTPS_PORT: String(httpsPort), DOOR_TLS: "tls internal" };
export const compose = (args, more = {}) => {
  const got = spawnSync("docker", ["compose", "-p", PROJECT, "-f", DOOR, "-f", OVERRIDE, ...args],
    { env: { ...env, ...more }, encoding: "utf8" });
  return { code: got.status, out: got.stdout, err: got.stderr };
};
export let ca = "";
export async function start(more = {}) {
  const up = compose(["up", "-d", "--force-recreate", "--pull", "never"], more);
  if (up.code !== 0) throw new Error(up.err);
  for (let tries = 0; tries < 30; tries += 1) {
    ca = compose(["exec", "-T", "door", "cat", "/data/caddy/pki/authorities/local/root.crt"], more).out;
    if (ca && (await raw(`GET / HTTP/1.1\r\nHost: ${HOST}\r\nConnection: close\r\n\r\n`)).startsWith("HTTP/1.1 404")) return;
    await sleep(500);
  }
  throw new Error("the door did not start");
}
export const log = () => {
  const id = compose(["ps", "-a", "-q", "door"]).out.trim();
  const got = spawnSync("docker", ["logs", id], { encoding: "utf8" });
  return got.stdout + got.stderr;
};
export function end() {
  const down = compose(["down", "--remove-orphans", "--timeout", "20"]);
  console.log(`down: exit ${down.code}`);
  stand.close();
}
export const tcp = (port = httpsPort) => tcpConnect({ host: "127.0.0.1", port, localAddress: CALLER });
export const secure = (options = {}, ready) => tlsConnect({ socket: tcp(), ca, servername: DOMAIN, ...options }, ready);

// Writes the bytes as they are (over TLS, or plain on `plain`) and gives what came back until the door closed, or `ms`.
export function raw(bytes, { plain, ms = 8_000, tls = {} } = {}) {
  return new Promise((resolve) => {
    let text = "";
    const socket = plain ? tcp(plain) : secure(tls, () => socket.write(bytes, "latin1"));
    if (plain) socket.on("connect", () => socket.write(bytes, "latin1"));
    const timer = setTimeout(() => socket.destroy(), ms);
    const timerEnd = () => { clearTimeout(timer); resolve(text); };
    function setTimeout(run, wait) { return globalThis.setTimeout(run, wait); }
    socket.on("data", (chunk) => { text += chunk.toString("latin1"); });
    socket.on("error", (error) => { text += `[${error.code ?? error.message}]`; });
    socket.on("close", timerEnd);
  });
}
export const networks = () => execFileSync("docker", ["network", "ls", "--format", "{{.Name}}"], { encoding: "utf8" });

// In front of a Fastify with the server's own body limit and no time limit of its own: large bodies, HTTP/2 limits,
// many open connections, and what `up -d` says to a door that cannot start.
import { spawnSync } from "node:child_process";
import { connect as h2 } from "node:http2";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { createRequire } from "node:module";
import { at, ca, CALLER, compose, DOMAIN, end, HOST, httpsPort, log, secure, sleep, start } from "./door.mjs";

const fastify = createRequire(at("../../projects/yaarian/services/backend/package.json"))("fastify");
const app = fastify({ bodyLimit: 16 * 1024, requestTimeout: 0 });
let arrived = 0;
app.addHook("onRequest", async () => { arrived += 1; });
app.post("/v1/x", async (request) => ({ got: JSON.stringify(request.body ?? null).length }));
app.get("/v1/x", async () => ({ ok: true }));
await app.listen({ port: 0, host: "127.0.0.1" });
const port = app.server.address().port;
const settings = { DOOR_SERVER_PORT: String(port) };

const post = (size, door) => new Promise((resolve) => {
  const body = JSON.stringify("a".repeat(size));
  const options = { host: "127.0.0.1", port: door ? httpsPort : port, path: "/v1/x", method: "POST", localAddress: CALLER, agent: false,
    ca, servername: DOMAIN, headers: { Host: HOST, "Content-Type": "application/json", "Content-Length": body.length } };
  const request = (door ? httpsRequest : httpRequest)(options, (response) => {
    response.resume();
    response.on("end", () => resolve(String(response.statusCode)));
    response.on("error", () => resolve("cut"));
  });
  request.on("error", (error) => resolve(error.code));
  request.end(body);
});
const count = (words) => Object.entries(words.reduce((all, one) => ({ ...all, [one]: (all[one] ?? 0) + 1 }), {})).map(([word, times]) => `${word} x${times}`).join(", ");

const session2 = () => {
  const session = h2(`https://${HOST}`, { createConnection: () => secure({ ALPNProtocols: ["h2"] }) });
  session.on("error", () => undefined);
  return session;
};
const base = { ":scheme": "https", ":authority": HOST, ":path": "/v1/x" };
const ask2 = (headers, first) => new Promise((resolve) => {
  const session = session2();
  const begin = Date.now();
  let status = "none";
  const stream = session.request({ ...base, ...headers }, { endStream: first === undefined });
  const done = (word) => { clearTimeout(timer); session.destroy(); resolve(`${word}, status ${status}, after ${((Date.now() - begin) / 1000).toFixed(1)} s`); };
  const timer = setTimeout(() => done("still open"), 45_000);
  stream.on("response", (got) => { status = got[":status"]; });
  stream.on("data", () => undefined);
  stream.on("error", (error) => done(error.code));
  stream.on("end", () => done("ended"));
  if (first !== undefined) stream.write(first);
});

try {
  await start(settings);
  const slow = ask2({ ":method": "POST", "content-type": "application/json", "content-length": "100" }, "a");
  for (const size of [20_000, 100_000, 400_000, 1_000_000]) {
    const [through, direct] = [[], []];
    for (let tries = 0; tries < 15; tries += 1) { through.push(await post(size, true)); direct.push(await post(size, false)); }
    console.log(`body of ${size}: through the door ${count(through)}; direct ${count(direct)}`);
  }
  const before = arrived;
  console.log("HTTP/2 headers of 15 000:", await ask2({ ":method": "GET", "x-own": "a".repeat(15_000) }));
  console.log("HTTP/2 headers of 17 500:", await ask2({ ":method": "GET", "x-own": "a".repeat(17_500) }), `; reached the server: ${arrived - before} of 2`);
  const id = compose(["ps", "-q", "door"], settings).out.trim();
  const memory = () => spawnSync("docker", ["stats", "--no-stream", "--format", "{{.MemUsage}}", id], { encoding: "utf8" }).stdout.trim();
  const empty = memory();
  const open = [];
  for (let round = 0; round < 10; round += 1) {
    await Promise.all(Array.from({ length: 50 }, () => new Promise((resolve) => {
      const socket = secure({}, () => { socket.write(`GET /v1/x HTTP/1.1\r\nHost: ${HOST}\r\n\r\n`); resolve(); });
      socket.on("data", () => undefined);
      socket.on("error", resolve);
      open.push(socket);
    })));
  }
  await sleep(500);
  console.log(`memory: ${empty} before, ${memory()} with ${open.filter((one) => !one.destroyed).length} connections open`);
  for (const socket of open) socket.destroy();
  console.log("HTTP/2 body that stops after one byte:", await slow);
  const rows = log().split("\n").filter((row) => row.includes(CALLER));
  console.log(`log rows with the caller's address: ${rows.length}`);
  const wrong = compose(["up", "-d", "--force-recreate", "--pull", "never"], { ...settings, DOOR_DOMAIN: "<name>" });
  await sleep(3_000);
  console.log(`unfilled <name>: up -d exits ${wrong.code}; then: ${compose(["ps", "-a", "--format", "{{.Status}}"], settings).out.trim()}`);
} finally {
  end();
  await app.close();
}
process.exit(0);

// How often does a refused body of 20 000 bytes (limit 16 KiB) come back as 502 instead of 413? Fastify with the server's
// own body limit behind the shipped door; one at a time, then eight at a time. Direct as the comparison.
import { createRequire } from "node:module";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { SHIPPED, at, compose, end, httpsPort, start } from "./door.mjs";

const fastify = createRequire(at("../../projects/yaarian/services/backend/package.json"))("fastify");
const app = fastify({ bodyLimit: 16 * 1024 });
app.post("/v1/x", async () => ({ ok: true }));
await app.listen({ port: 0, host: "127.0.0.1" });
const { port } = app.server.address();
const post = (size, door) => new Promise((resolve) => {
  const options = { host: "127.0.0.1", port: door ? httpsPort : port, path: "/v1/x", method: "POST", agent: false, servername: "door.test",
    rejectUnauthorized: false, headers: { Host: `door.test:${httpsPort}`, "Content-Type": "application/json", "Content-Length": size } };
  const request = (door ? httpsRequest : httpRequest)(options, (response) => {
    response.resume();
    response.on("end", () => resolve(response.statusCode));
  });
  request.on("error", (error) => resolve(error.code));
  request.end("a".repeat(size));
});
const many = async (size, door, wide, rounds) => {
  const counts = {};
  for (let round = 0; round < rounds; round += 1) {
    for (const got of await Promise.all(Array.from({ length: wide }, () => post(size, door)))) counts[got] = (counts[got] ?? 0) + 1;
  }
  return JSON.stringify(counts);
};
try {
  await start({ caddyfile: SHIPPED, tls: "tls internal", domain: "door.test" });
  // The door of my harness stands in front of its own small stand-in: put this Fastify there instead.
  const up = compose(["up", "-d", "--force-recreate", "--pull", "never"], undefined, { DOOR_SERVER_PORT: String(port) });
  if (up.code !== 0) throw new Error(up.err);
  for (let tries = 0; tries < 40 && await post(10, true) !== 400; tries += 1) await new Promise((resolve) => setTimeout(resolve, 500));
  for (const size of [17_000, 20_000, 40_000]) {
    console.log(`${size} bytes: door, one at a time ${await many(size, true, 1, 300)}; door, eight at a time ${await many(size, true, 8, 60)}; `
      + `direct, eight at a time ${await many(size, false, 8, 60)}`);
  }
} finally {
  end();
  await app.close();
}
process.exit(0);

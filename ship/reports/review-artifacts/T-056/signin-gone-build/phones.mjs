// The phones and the normal person, in a thread of their own so that they do not share the server's event loop.
import { randomBytes } from "node:crypto";
import { Agent, request } from "node:http";
import { connect } from "node:net";
import { performance } from "node:perf_hooks";
import { parentPort } from "node:worker_threads";

const now = () => performance.timeOrigin + performance.now();
const MAX_OPEN = 8_000; // phones open at once; a skipped one is counted, never silently
const NORMAL_EVERY_MS = 100;
const NORMAL_TIMEOUT_MS = 10_000;
const unknownToken = () => `yr1_${randomBytes(32).toString("base64url")}`;

function head(kind, token) {
  const file = kind === "fileLeave";
  return [file ? "PUT /v1/trial/x HTTP/1.1" : "GET /v1/me/profile HTTP/1.1", "host: 127.0.0.1",
    `authorization: Bearer ${token}`,
    ...(file ? ["content-type: image/jpeg", "content-length: 10", "yaarian-upload-key: SECRETKEY_SECRETKEY_01"] : []),
    "", ""].join("\r\n");
}

function ask(port, agent, token) {
  const started = now();
  return new Promise((resolve) => {
    const done = (status) => resolve({ status, ms: now() - started });
    const req = request({ host: "127.0.0.1", port, path: "/v1/me/profile", agent,
      headers: { authorization: `Bearer ${token}` } }, (res) => { res.resume(); res.on("end", () => done(res.statusCode)); });
    req.setTimeout(NORMAL_TIMEOUT_MS, () => req.destroy(new Error("timeout")));
    req.on("error", () => done(0));
    req.end();
  });
}

async function run({ port, kind, rate, seconds, normalToken, tokens }) {
  const agent = new Agent({ keepAlive: true });
  const asked = [], open = new Set(), statuses = {};
  let sent = 0, skipped = 0, errors = 0, lastPhoneAt = now();
  const stays = kind === "unknownStay";
  const phone = () => {
    const token = kind === "realLeave" ? tokens[sent % tokens.length] : unknownToken();
    sent++;
    const socket = connect(port, "127.0.0.1");
    open.add(socket);
    socket.on("error", () => { errors++; });
    socket.on("close", () => open.delete(socket));
    socket.on("connect", () => {
      lastPhoneAt = now();
      if (!stays) return socket.write(head(kind, token), () => socket.destroy());
      socket.write(head(kind, token));
      socket.once("data", (data) => {
        const status = /^HTTP\/1\.1 (\d{3})/.exec(data.toString("latin1"))?.[1] ?? "?";
        statuses[status] = (statuses[status] ?? 0) + 1;
        socket.destroy();
      });
    });
  };
  const started = now();
  const person = setInterval(() => { asked.push(ask(port, agent, normalToken)); }, NORMAL_EVERY_MS);
  await new Promise((resolve) => {
    const crowd = setInterval(() => {
      const passed = now() - started;
      if (passed >= seconds * 1_000) { clearInterval(crowd); clearInterval(person); return resolve(); }
      const due = Math.floor(passed * rate / 1_000) - sent - skipped;
      for (let i = 0; i < due; i++) if (open.size < MAX_OPEN) phone(); else skipped++;
    }, 2);
  });
  const crowdSeconds = (now() - started) / 1_000;
  const normal = await Promise.all(asked);
  // Phones that stay are given the time of a sign-in to be answered.
  for (let waited = 0; open.size && waited < 5_000; waited += 20) await new Promise((r) => setTimeout(r, 20));
  const unanswered = open.size;
  for (const socket of open) socket.destroy();
  agent.destroy();
  return { normal, sent, skipped, errors, unanswered, statuses, lastPhoneAt, reached: sent / crowdSeconds };
}

parentPort.on("message", (order) => {
  run(order).then((result) => parentPort.postMessage(result),
    (error) => parentPort.postMessage({ failed: String(error?.message ?? error) }));
});

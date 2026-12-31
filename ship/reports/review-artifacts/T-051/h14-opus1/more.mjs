// Statuses only, straight at the server: which reads and which writes of person a work now. Usage: node more.mjs
import { readFileSync } from "node:fs";
const { a, b, friendship } = JSON.parse(readFileSync(new URL("people.json", import.meta.url), "utf8"));
const ask = async (method, path, body) => {
  const reply = await fetch(`http://127.0.0.1:27702${path}`, { method, signal: AbortSignal.timeout(8_000),
    headers: { "Client-Version": "1.0.0", Authorization: `Bearer ${a.key}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body && JSON.stringify(body) }).catch(() => ({ status: 0 }));
  return `${method} ${path.replaceAll(/[a-z]+_[A-Za-z0-9-]{8,}/g, "<id>").slice(0, 45)} ${reply.status}`;
};
for (const one of [["GET", "/v1/friendships"], ["GET", `/v1/friendships/${friendship}/messages`], ["GET", "/v1/friend-requests"],
  ["GET", "/v1/discovery"], ["GET", `/v1/profiles/${b.id}`], ["GET", "/v1/account/status"],
  ["POST", "/v1/reports", { targetAccountId: b.id, context: "profile", category: "other", text: "x" }],
  ["PUT", "/v1/me/profile", { interests: ["chess"], languages: ["en"] }]]) console.log(await ask(...one));

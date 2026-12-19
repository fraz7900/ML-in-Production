// T-024 Opus round 1: boundary probe of RoomParticipantClaims.ttlSeconds at head f6e90f6.
// Run from projects/yaarian after `npm ci --ignore-scripts && npm run build:shared`:
//   node <this file> ./packages/shared/dist/index.js
// Expected: only integers 1..60 are accepted. Exit 1 on any unexpected result.
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const target = process.argv[2];
if (!target) throw new Error("usage: node ttl-boundary-probe.mjs <path to shared dist/index.js>");
const shared = await import(pathToFileURL(resolve(target)).href);

const base = {
  room: shared.newOpaqueId("call"),
  identity: shared.newOpaqueId("cp"),
  name: "alice_1",
  canPublishAudio: true,
  canPublishVideo: false,
  canPublishData: false,
};
if (!shared.RoomParticipantClaims.safeParse({ ...base, ttlSeconds: 60 }).success) {
  throw new Error("base sample does not parse; fix the probe before trusting results");
}

const accept = [1, 2, 30, 59, 60];
const reject = [0, -0, -1, 61, 60.0001, 120, 600, 601, 2 ** 31, Number.MAX_SAFE_INTEGER, Infinity, -Infinity, NaN,
  0.5, 59.5, "60", null, undefined, true];
const results = [];
for (const v of accept) results.push({ ttl: String(v), expected: "accept", got: parse(v) });
for (const v of reject) results.push({ ttl: String(v), expected: "reject", got: parse(v) });
results.push({ ttl: "<missing key>", expected: "reject", got: parseMissing() });

const wrong = results.filter((r) => r.expected !== r.got);
console.log(JSON.stringify({ constant: shared.ROOM_TOKEN_TTL_SECONDS, results, wrong }, null, 2));
process.exit(wrong.length === 0 ? 0 : 1);

function parse(ttlSeconds) {
  return shared.RoomParticipantClaims.safeParse({ ...base, ttlSeconds }).success ? "accept" : "reject";
}
function parseMissing() {
  return shared.RoomParticipantClaims.safeParse(base).success ? "accept" : "reject";
}

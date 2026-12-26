// staging.mjs of the J1 review, for this image: first-test's server fills the database, first-test-2 upgrades it beside that one.
import { readFileSync, writeFileSync } from "node:fs";
let text = readFileSync("/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051/j1-opus-r1/staging.mjs", "utf8");
for (const [from, to] of [["yaarian-backend:first-test", "yaarian-backend:first-test-2"], ["yaarian-backend:t051-h1e", "yaarian-backend:first-test"],
  ["yaarian_j1opus_stage", "yaarian_j2opus_stage"], ["yaarian-j1r-", "yaarian-j2r-"], ["wss://livekit.j1r.invalid", "wss://livekit.example.invalid"],
  ["INVITATION_REQUIRED: \"true\" };", "INVITATION_REQUIRED: \"true\", FRIEND_CALLS_ENABLED: \"false\", MIN_CLIENT_VERSION: \"0.1.0\" };"],
  ["...(body && { \"content-type\": \"application/json\" }), ...headers }", "\"client-version\": \"0.1.0\", ...(body && { \"content-type\": \"application/json\" }), ...headers }"],
  ["\"MIN_CLIENT_VERSION=1\"", "\"FRIEND_CALLS_ENABLED unsaid\", { FRIEND_CALLS_ENABLED: undefined }], [\"MIN_CLIENT_VERSION=1\""]]) {
  if (!text.includes(from)) throw new Error(`not there: ${from}`);
  text = text.replaceAll(from, to);
}
writeFileSync(new URL("staging.mjs", import.meta.url), text);

// Adds an env-selected fault to the SCRATCH copy of calls/routes.ts: an accept by the second session (the only session with a
// short expiry in these tests) causes one extra VoIP push. R2_MUTANT unset = the original behaviour.
// Also builds the account-filter variants with all pushes delayed.
import { readFileSync, writeFileSync } from "node:fs";

const here = import.meta.dirname;
const src = `${here}/yaarian/services/backend/src`;

function once(text, from, to) {
  if (text.split(from).length !== 2) throw new Error(`anchor not unique: ${from}`);
  return text.replace(from, () => to);
}

const original = readFileSync(`${here}/../../projects/yaarian/services/backend/src/calls/routes.ts`, "utf8");
writeFileSync(`${src}/calls/routes.ts`, once(original, '      if (next !== "accepted") {\n', `      if (next === "accepted" && process.env.R2_MUTANT) {
        const row = await one<{ second: boolean }>(db,
          "SELECT expires_at < clock_timestamp() + interval '2 days' AS second FROM sessions WHERE token_hash = $1", [session.tokenHash]);
        const target = process.env.R2_MUTANT === "caller" ? call.caller : call.callee;
        if (row?.second) deliver([target], () => services.delivery.voip(target, async () => ({
          kind: "call.ringing", callId: id, friendshipId: call.friendship_id, ringExpiresAt: call.ring_expires_at.toISOString(),
          callerHandle: "marker_owl_1",
        })));
      }
      if (next !== "accepted") {
`));

const HOOK = "  let afterRingRead: (callId: string) => Promise<void> = async () => undefined;\n";
const filtered = readFileSync(`${src}/r2-plain-filter.test.ts`, "utf8");
for (const ms of [100, 200, 300]) {
  writeFileSync(`${src}/r2-all-${ms}-filter.test.ts`,
    once(filtered, HOOK, `  let afterRingRead: (callId: string) => Promise<void> = () => pause(${ms});\n`));
}

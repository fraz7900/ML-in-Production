import assert from "node:assert/strict";

import { ServerEvent, roomTokenResponseSchema } from "file:///home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-011-review-astra/projects/yaarian/packages/shared/dist/index.js";

import { parsePrivate } from "file:///home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-011-review-astra/projects/yaarian/scripts/e2e-client.ts";
import { inspectToken } from "file:///home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-011-review-astra/projects/yaarian/scripts/e2e-token.ts";

const callId = `call_${"c".repeat(22)}`;
const frame = { v: 1, type: "call.accepted", eventId: `evt_${"e".repeat(22)}`, callId };
assert.deepEqual(parsePrivate(ServerEvent, frame, "fixture event"), frame);
assert.throws(() => parsePrivate(ServerEvent, { ...frame, extra: true }, "fixture event"), /strict schema/);
assert.throws(() => parsePrivate(ServerEvent, { ...frame, peer: { host: "::1" } }, "fixture event"), /IP literal/);

const accountId = `acct_${"a".repeat(22)}`;
const identity = `cp_${"p".repeat(22)}`;
const handle = "chaiowl";
const exp = 1_800_000_000;
const claims = {
  iss: process.env.LIVEKIT_API_KEY ?? "devkey", sub: identity, name: handle, nbf: exp - 60, exp,
  video: {
    room: callId, roomJoin: true, canPublish: true, canSubscribe: true,
    canPublishData: false, canPublishSources: ["microphone"],
  },
};
const serverUrl = "ws://localhost:7880";
const expiresAt = new Date(exp * 1_000).toISOString();
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const schema = roomTokenResponseSchema({ allowLocalDev: true });

function inspectFixture(payload: object) {
  // This fixture exercises claim inspection locally. It has no usable signature.
  const token = `${encode({ alg: "HS256" })}.${encode(payload)}.fixture`;
  return inspectToken(parsePrivate(schema, { token, expiresAt, serverUrl }, "fixture token"), callId, handle, [accountId]);
}

assert.equal(inspectFixture(claims).identity, identity);
assert.throws(() => inspectFixture({ ...claims, metadata: "unexpected" }), /strict schema/);
console.log("Yaarian e2e harness smoke passed (offline fixtures).");

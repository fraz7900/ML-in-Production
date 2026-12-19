// F-T-011-401 probe (fix2 Opus check). Run from projects/yaarian at the PR head:
//   npx tsx <this file> "$PWD/scripts/e2e-token.ts"
// Feeds inspectToken unsigned fixture JWTs whose participant identity embeds a stored installation UUID in
// several spellings that the shared CallParticipantIdentity schema (cp_ + base64url) accepts. Prints, per
// spelling, whether the stable-value check rejects it at HEAD and whether the 85c4654 predicate would have.
import assert from "node:assert/strict";

const [modulePath] = process.argv.slice(2);
assert(modulePath, "pass the absolute path of scripts/e2e-token.ts");
void import(modulePath).then(({ inspectToken }) => main(inspectToken));

function main(inspectToken: (...args: unknown[]) => unknown) {

const callId = `call_${"c".repeat(22)}`;
const accountId = `acct_${"a".repeat(22)}`;
const handle = "chaiowl";
const exp = 1_800_000_000;
const installId = "abcdefab-cdef-4abc-abcd-efabcdefabcd";
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

function inspect(sub: string) {
  const payload = {
    iss: process.env.LIVEKIT_API_KEY ?? "devkey", sub, name: handle, nbf: exp - 60, exp,
    video: { room: callId, roomJoin: true, canPublish: true, canSubscribe: true,
      canPublishData: false, canPublishSources: ["microphone"] },
  };
  const access = { token: `${encode({ alg: "HS256" })}.${encode(payload)}.fixture`,
    expiresAt: new Date(exp * 1_000).toISOString(), serverUrl: "ws://localhost:7880" };
  return inspectToken(access, callId, handle, [accountId], [accountId, installId]);
}

const compact = installId.replaceAll("-", "");
const spellings: Record<string, string> = {
  control: `cp_${"p".repeat(22)}`,
  canonicalUpper: installId.toUpperCase(),
  compactUpper: compact.toUpperCase(),
  partlyHyphenated: `${installId.slice(0, 13)}${installId.slice(14).replaceAll("-", "")}`,
  underscoreSeparated: installId.replaceAll("-", "_"),
  base64urlBytes: Buffer.from(compact, "hex").toString("base64url"),
};

const oldPredicateRejects = (sub: string) => sub.toLowerCase().includes(installId.toLowerCase());
for (const [label, spelling] of Object.entries(spellings)) {
  const sub = label === "control" ? spelling : `cp_${spelling}`;
  let head: string;
  try {
    inspect(sub);
    head = "ACCEPTED";
  } catch (error) {
    head = /stable user value/.test(String(error)) ? "REJECTED" : `OTHER_ERROR ${String(error).slice(0, 80)}`;
  }
  console.log(`${label}: head=${head} base85c4654=${oldPredicateRejects(sub) ? "REJECTED" : "ACCEPTED"}`);
}
}

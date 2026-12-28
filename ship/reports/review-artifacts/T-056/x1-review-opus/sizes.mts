// What the real ApiClient puts on the wire for the longest input of every write, by capturing its fetch.
import { ApiClient } from "../../projects/yaarian/apps/mobile/src/api/client";
import { createPracticeApi } from "../../projects/yaarian/apps/mobile/src/practice/practiceApi";
import * as callApi from "../../projects/yaarian/apps/mobile/src/calls/callApi";
import * as shared from "../../projects/yaarian/packages/shared/dist/index.js";

const LIMIT = 16_384;
const seen: { what: string; bytes: number }[] = [];
let what = "";
const fetchImpl = (async (_url: string, init: { body?: string }) => {
  seen.push({ what, bytes: init.body === undefined ? 0 : Buffer.byteLength(init.body) });
  return new Response("{}", { status: 500 });
}) as unknown as typeof fetch;
const api = new ApiClient({ baseUrl: "http://127.0.0.1:1", getToken: () => "t", fetchImpl });

const id = (prefix: string) => `${prefix}_${"a".repeat(64)}`;
const uuid = "ffffffff-ffff-4fff-bfff-ffffffffffff";
const receipt = `cr1_${"a".repeat(341)}A`;
const run = async (name: string, send: () => Promise<unknown>) => {
  what = name;
  const before = seen.length;
  let refused = "";
  try { await send(); } catch (error) { refused = error instanceof Error ? error.constructor.name : "?"; }
  if (seen.length === before) seen.push({ what: `${name} NOT SENT (${refused})`, bytes: -1 });
};
const N = shared.CHAT_MESSAGE_MAX_LENGTH;
const texts: Record<string, string> = {
  "control letters (JSON.stringify writes 6 bytes)": "\u0001".repeat(N),
  "lone surrogates (6 bytes)": "\ud800".repeat(N),
  "quotes and backslashes": "\"\\".repeat(N / 2),
  "three-byte letters": "漢".repeat(N),
  "pairs": "𐐀".repeat(N / 2),
  "1 MiB of spaces around": `${" ".repeat(1 << 19)}${"\u0001".repeat(N)}${"\u00a0".repeat(1 << 18)}`,
};
for (const [kind, text] of Object.entries(texts)) {
  await run(`message, ${kind}`, () => api.sendMessage({ friendshipId: id("fshp"), text }));
  await run(`report, ${kind}`, () => api.report({ targetAccountId: id("acct"), context: "chat", category: "threats_or_violence", text, messageId: id("msg") }));
}
const interests = Array(shared.MAX_INTERESTS).fill("a".repeat(32));
const languages = Array(shared.MAX_LANGUAGES).fill("aaa");
await run("profile, pairs", () => api.saveMyProfile({ interests, languages, bio: "𐐀".repeat(shared.BIO_MAX_LENGTH) }));
await run("profile, quotes", () => api.saveMyProfile({ interests, languages, bio: "\"".repeat(shared.BIO_MAX_LENGTH) }));
await run("register", () => api.register({ installId: uuid, clientVersion: "9999.9999.9999", handle: "a".repeat(20), declaredAdult: true, acceptedTermsVersion: "2026-12-16" }));
for (const promptId of Object.keys(shared.INTRO_PROMPTS)) {
  const { placeholder } = shared.INTRO_PROMPTS[promptId as shared.IntroPromptId];
  await run(`friend request ${promptId}`, () => api.sendFriendRequest({ to: id("acct"), introPromptId: promptId,
    ...(placeholder === "language" ? { introLanguage: "aaa" } : {}), ...(placeholder === "interest" ? { introInterest: "a".repeat(32) } : {}) }));
}
await run("friend request action", () => api.actOnFriendRequest({ requestId: id("freq"), action: "decline" }));
await run("consent v1", () => api.setCallConsent({ friendshipId: id("fshp"), enabled: false }));
await run("consent v2", () => api.setCallConsentOffer({ friendshipId: id("fshp"), enabled: false }));
await run("consent confirm", () => api.confirmCallConsent(id("fshp"), receipt));
await run("call settings", () => api.setCallSettings({ receiveCalls: false, quietHours: { startUtcMinute: 1439, endUtcMinute: 1438 } }));
await run("block", () => api.block({ accountId: id("acct") }));
const talk = createPracticeApi(api);
await run("practice request", () => talk.create({ kind: "practice", to: id("acct"), language: "aaa", idempotencyKey: uuid,
  promptId: "practice_together" }));
await run("practice cancel", () => talk.act(id("treq"), "cancel"));
await run("practice switch", () => talk.setRequests(false));
const practiceCalls = callApi.createPracticeCallApi(api);
await run("practice accept", () => practiceCalls.accept(id("treq")));
await run("practice end", () => practiceCalls.end(id("call")));
const calls = callApi.createCallApi(api, { environment: "development" } as never);
await run("call create", () => calls.createCall(id("fshp")));
await run("call act", () => calls.act(id("call"), "decline" as never));
await run("room token", () => calls.fetchRoomToken(id("call")));
await run("renew", () => api.renewSession());
await run("sign out", () => api.deleteSession());
await run("delete account", () => api.deleteAccount());
for (const { what: name, bytes } of seen) console.log(String(bytes).padStart(6), name);
const most = Math.max(...seen.map((one) => one.bytes));
console.log("largest", most, "of", LIMIT, most <= LIMIT ? "fits" : "TOO LARGE");
console.log("callApi exports", Object.keys(callApi).join(" "));

// The text length (UTF-16 units) at which a wholly escaped message would pass the limit: when must the PR's test turn red?
const frame = Buffer.byteLength(JSON.stringify({ friendshipId: "", text: "" }));
console.log("escaped message passes 16 KiB above about", Math.floor((LIMIT - frame) / 6), "units");

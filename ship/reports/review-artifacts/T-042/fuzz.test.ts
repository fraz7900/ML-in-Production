// Review scratch (T-042 / PR #195): differential fuzz of parseServerData against an independent oracle, plus sizes.
import * as shared from "@yaarian/shared";
import { z } from "zod";

import { FriendRequestList, FriendshipList, MessageList } from "../../src/api/endpoints";
import { Catalog } from "../../src/catalog";
import { roomTokenSchemaFor } from "../../src/calls/roomTokenPolicy";
import { MAX_FRAME_CHARS, MAX_REPLY_CHARS, parseServerData } from "../../src/serverData";

const id = (p: string, c = "A", n = 22) => `${p}_${c.repeat(n)}`;
const ts = "2026-12-16T12:00:00.000Z";
const request = { id: id("freq"), from: id("acct"), to: id("acct", "B"), introPromptId: "practise_language", introLanguage: "ur", status: "pending", createdAt: ts, expiresAt: ts };
const message = { id: id("msg"), friendshipId: id("fshp"), from: id("acct"), text: "hi", sentAt: ts };
const friendship = { id: id("fshp"), friend: id("acct"), friendHandle: "chai", since: ts };
const profile = { accountId: id("acct"), handle: "chai", interests: ["cricket"], languages: ["ur"] };
const consent = { friendshipId: id("fshp"), mine: true, mutual: true, warmedUp: true, revision: 3 };
const offer = { friendshipId: id("fshp"), mine: true, mutual: false, warmedUp: true, receipt: `cr1_${"a".repeat(341)}A` };
const settings = { receiveCalls: true, quietHours: { startUtcMinute: 5, endUtcMinute: 9 }, revision: 2 };
const call = { id: id("call"), friendshipId: id("fshp"), caller: id("acct"), callee: id("acct", "B"), state: "ringing", createdAt: ts, ringExpiresAt: "2026-12-16T12:01:00.000Z" };
const env = (v: number, type: string, rest: object) => ({ v, eventId: id("evt"), type, ...rest });

const CASES: [string, z.ZodType, unknown][] = [
  ["register", shared.RegisterResponse, { accountId: id("acct"), handle: "chai", sessionToken: `yr1_${"a".repeat(43)}`, expiresAt: ts, ageAssurance: "declared" }],
  ["discovery", shared.DiscoveryPage, { items: [profile, profile], nextCursor: null }],
  ["catalog", Catalog, { interests: ["cricket"], languages: ["ur"] }],
  ["requests", FriendRequestList, { items: [request, request] }],
  ["friends", FriendshipList, { items: [friendship] }],
  ["messages", MessageList, { items: [message, message] }],
  ["consent", shared.CallConsentState, consent],
  ["offer", shared.CallConsentOffer, offer],
  ["confirmed", shared.CallConsentConfirmed, { revision: 1 }],
  ["settings", shared.CallSettingsState, settings],
  ["token-prod", roomTokenSchemaFor("production")!, { token: "a.b.c", serverUrl: "wss://lk.example.invalid", expiresAt: ts }],
  ["token-dev", roomTokenSchemaFor("development")!, { token: "a.b.c", serverUrl: "ws://127.0.0.1:7880", expiresAt: ts }],
  ...([1, 2] as const).flatMap((v): [string, z.ZodType, unknown][] => {
    const schema = (v === 1 ? shared.ServerEvent : shared.ServerEventV2) as z.ZodType;
    return [
      [`v${v} request`, schema, env(v, "friend.request.received", { request })],
      [`v${v} message`, schema, env(v, "chat.message", { message })],
      [`v${v} consent`, schema, env(v, "consent.updated", v === 1 ? { state: consent } : { offer })],
      [`v${v} settings`, schema, env(v, "call_settings.updated", { settings })],
      [`v${v} ringing`, schema, env(v, "call.ringing", { call })],
      [`v${v} ended`, schema, env(v, "call.ended", { callId: id("call"), reason: "hangup" })],
      [`v${v} error`, schema, env(v, "error", { code: "internal", refEventId: id("evt") })],
    ];
  }),
];

let seed = 195;
const rnd = (n: number) => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return Math.floor((seed / 2147483648) * n);
};
const pick = <T,>(xs: readonly T[]): T => xs[rnd(xs.length)]!;

const KEYS = ["__proto__", "constructor", "toString", "hasOwnProperty", "length", "0", "", "type", "v", "items", "revision", "receipt", "state", "offer", "mine", "email", "ip", "kind", "acceptedByThisSession", "error", "text"];
const VALUES: unknown[] = [null, true, false, 0, 1, -1, 1.5, "", "x", "call.ended", "ringing", [], {}, [[]], [{}], { a: { b: 1 } }, { type: "chat.message" }, consent, offer, call, message, "ur", ts];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const define = (o: Obj, k: string, v: unknown) => Object.defineProperty(o, k, { value: v, enumerable: true, configurable: true, writable: true });

function nodes(v: unknown): (Obj | unknown[])[] {
  if (Array.isArray(v)) return [v, ...v.flatMap(nodes)];
  if (isObj(v)) return [v, ...Object.values(v).flatMap(nodes)];
  return [];
}

function mutate(root: unknown): void {
  const node = pick(nodes(root));
  const value = JSON.parse(JSON.stringify(pick(VALUES)));
  if (Array.isArray(node)) {
    if (rnd(2) === 0 || node.length === 0) node.push(value);
    else node[rnd(node.length)] = value;
    return;
  }
  const keys = Object.keys(node);
  const kind = rnd(10);
  if (kind < 6 || keys.length === 0) define(node, pick(KEYS), value);
  else if (kind < 8) delete node[pick(keys)];
  else define(node, pick(keys), value);
}

/** Oracle, not using the PR's walker: let zod itself name the unknown keys, delete them, and try again. */
function oracle(schema: z.ZodType, text: string): { ok: true; data: unknown } | { ok: false } {
  const value: unknown = JSON.parse(text);
  for (const node of nodes(value)) if (!Array.isArray(node)) delete node["__proto__"];
  for (;;) {
    const parsed = schema.safeParse(value);
    if (parsed.success) return { ok: true, data: parsed.data };
    const unknown = parsed.error.issues.filter((issue) => issue.code === "unrecognized_keys");
    if (unknown.length === 0) return { ok: false };
    for (const issue of unknown) {
      const at = issue.path.reduce<unknown>((v, k) => (v as Obj)[k as string], value) as Obj;
      for (const key of (issue as unknown as { keys: string[] }).keys) delete at[key];
    }
  }
}

it("agrees with the oracle on random replies and frames", () => {
  const stats = { total: 0, accepted: 0, acceptedWithExtras: 0, refused: 0 };
  for (const [name, schema, good] of CASES) {
    for (let i = 0; i < 6000; i += 1) {
      const value = JSON.parse(JSON.stringify(good));
      for (let m = rnd(4); m >= 0; m -= 1) mutate(value);
      const text = JSON.stringify(value);
      const actual = parseServerData(schema, JSON.parse(text));
      const expected = oracle(schema, text);
      stats.total += 1;
      if (actual.ok) stats.accepted += 1;
      else stats.refused += 1;
      if (actual.ok && !schema.safeParse(JSON.parse(text)).success) stats.acceptedWithExtras += 1;
      if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${name}: ${text}\n${JSON.stringify(actual)}\n${JSON.stringify(expected)}`);
    }
  }
  process.stdout.write(`FUZZ ${JSON.stringify(stats)}\n`);
  expect(stats.acceptedWithExtras).toBeGreaterThan(1000);
  expect(stats.refused).toBeGreaterThan(1000);
});

it("largest valid values, plain and with every string character escaped", () => {
  const A = id("acct", "A", 64);
  const B = id("acct", "B", 64);
  const slug = "a".repeat(32);
  const big = "\u0001".repeat(1000);
  const max = {
    messages: { items: Array(200).fill({ id: id("msg", "A", 64), friendshipId: id("fshp", "A", 64), from: A, text: big, sentAt: ts }) },
    requests: { items: Array(200).fill({ ...request, id: id("freq", "A", 64), from: A, to: B, introPromptId: "shared_interest", introLanguage: undefined, introInterest: slug, status: "cancelled" }) },
    friends: { items: Array(200).fill({ id: id("fshp", "A", 64), friend: A, friendHandle: "a".repeat(20), since: ts }) },
    discovery: { items: Array(50).fill({ accountId: A, handle: "a".repeat(20), interests: Array(10).fill(slug), languages: Array(5).fill("urd") }), nextCursor: "a".repeat(256) },
    catalog: { interests: Array(200).fill(slug), languages: Array(200).fill("urd") },
  };
  const schemas: Record<string, z.ZodType> = { messages: MessageList, requests: FriendRequestList, friends: FriendshipList, discovery: shared.DiscoveryPage, catalog: Catalog };
  const strings = (v: unknown): string[] => (typeof v === "string" ? [v] : Array.isArray(v) ? v.flatMap(strings) : isObj(v) ? Object.values(v).flatMap(strings) : []);
  for (const [name, value] of Object.entries(max)) {
    const text = JSON.stringify(value);
    expect(parseServerData(schemas[name]!, JSON.parse(text)).ok).toBe(true);
    const structural = text.length - strings(value).reduce((n, s) => n + JSON.stringify(s).length - 2, 0);
    const escaped = structural + strings(value).reduce((n, s) => n + 6 * s.length, 0);
    process.stdout.write(`SIZE ${name} plain=${text.length} allEscaped=${escaped} limit=${MAX_REPLY_CHARS}\n`);
    expect(escaped).toBeLessThan(MAX_REPLY_CHARS);
  }
  const frame = JSON.stringify(env(2, "chat.message", { message: max.messages.items[0] }));
  process.stdout.write(`SIZE frame=${frame.length} limit=${MAX_FRAME_CHARS}\n`);
});

it("cost of the extra walk", () => {
  const time = (label: string, run: () => unknown) => {
    run();
    const start = performance.now();
    for (let i = 0; i < 5; i += 1) run();
    process.stdout.write(`TIME ${label} ${((performance.now() - start) / 5).toFixed(1)} ms\n`);
  };
  const list = JSON.stringify({ items: Array(200).fill({ ...message, text: "\u0001".repeat(1000) }) });
  time("JSON.parse only, largest messages", () => JSON.parse(list));
  time("strict only (old)", () => MessageList.safeParse(JSON.parse(list)));
  time("drop then strict (new)", () => parseServerData(MessageList, JSON.parse(list)));
  const hostile = `{"items":[${"{},".repeat(690_000)}{}]}`;
  process.stdout.write(`hostile length ${hostile.length}\n`);
  time("hostile strict only (old)", () => MessageList.safeParse(JSON.parse(hostile)));
  time("hostile drop then strict (new)", () => parseServerData(MessageList, JSON.parse(hostile)));
});

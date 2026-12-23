// REVIEW T-041 S5a, point 1. Written before the author's twin test was read.
// The same steps for two fresh pairs. In one the ending person does the ordinary act, in the other they block. Everything the
// OTHER person gets over the real HTTP routes and real sockets (protocols v1 and v2) is recorded raw and compared.
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

import { newOpaqueId } from "../../projects/yaarian/packages/shared/dist/index.js";
import { buildApp, startServer } from "../../projects/yaarian/services/backend/src/app.js";
import { PairLockScenario, type User } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { roomStub } from "../../projects/yaarian/services/backend/src/test-room-media.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";
import { seedPracticeCall } from "../../projects/yaarian/services/backend/src/test-practice-call.js";

type Suite = Awaited<ReturnType<typeof isolatedDatabase>>;
interface Got { [step: string]: unknown }
interface Options { act: "ordinary" | "block"; token?: boolean }

let suite: Suite;
let s: PairLockScenario;
let app: ReturnType<typeof buildApp>;
let origin: string;
let closeFails = false;
let openGate: { entered: () => void; released: Promise<void> } | undefined;
const pushes: Array<{ account: string; kind: string; payload: unknown }> = [];
const stub = roomStub();
const media = {
  ...stub.media,
  open: async (id: string, nonce: string) => {
    const gate = openGate;
    if (gate) { gate.entered(); await gate.released; }
    return stub.media.open(id, nonce);
  },
  close: async (id: string, who: string[], sid?: string) => {
    if (closeFails) throw new Error("livekit down");
    return stub.media.close(id, who, sid);
  },
};

beforeAll(async () => {
  suite = await isolatedDatabase();
  s = new PairLockScenario(suite, {}, media);
  app = buildApp({ config: { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 20 }, pool: suite.pool, redisPrefix: suite.redisPrefix, media,
    push: {
      standard: async (account, payload) => { pushes.push({ account, kind: "standard", payload }); },
      voip: async (account, payload) => { pushes.push({ account, kind: "voip", payload }); },
    } });
  origin = `http://127.0.0.1:${await startServer(app, 0)}`;
});
afterAll(async () => {
  await app?.close();
  await s?.finish();
  await suite?.close();
});

async function http(method: string, path: string, user: User, body?: object, headers: Record<string, string> = {}) {
  const response = await fetch(`${origin}${path}`, { method, headers: { authorization: `Bearer ${user.sessionToken}`,
    ...(body ? { "content-type": "application/json" } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) as Record<string, unknown> : null,
    headers: { cache: response.headers.get("cache-control"), vary: response.headers.get("vary"), type: response.headers.get("content-type") } };
}

async function watch(user: User, protocol: string) {
  const frames: unknown[] = [];
  const socket = new WebSocket(`${origin.replace("http", "ws")}/v1/events`, [protocol, user.sessionToken]);
  socket.addEventListener("message", (event) => frames.push(JSON.parse(String(event.data))));
  socket.addEventListener("close", (event) => frames.push({ closed: event.code }));
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => resolve(), { once: true });
    socket.addEventListener("error", () => reject(new Error("socket")), { once: true });
  });
  return { frames, socket };
}

const act = (callId: string, user: User, action: string) => http("POST", `/v1/calls/${callId}/actions`, user, { callId, action });
const block = (user: User, target: User) => http("POST", "/v1/blocks", user, { accountId: target.accountId });

// Ids and times become names that depend only on where they come from.
function normal(value: unknown, names: Map<string, string>): unknown {
  let text = JSON.stringify(value);
  for (const [id, name] of names) text = text.replaceAll(id, name);
  return JSON.parse(text.replaceAll(/evt_[A-Za-z0-9_-]+/g, "EVT").replaceAll(/freq_[A-Za-z0-9_-]+/g, "FREQ").replaceAll(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "TIME"));
}

interface Setup { callId: string; friendshipId?: string; requestId?: string; ender: User; other: User }
type Prepare = (a: User, b: User) => Promise<Setup>;

async function friendCall(caller: User, callee: User, accept: boolean) {
  const friendshipId = await s.callEnabled(caller, callee);
  const ring = await http("POST", "/v1/calls", caller, { friendshipId });
  if (ring.status !== 201) throw new Error(`ring ${ring.status} ${JSON.stringify(ring.body)}`);
  const callId = ring.body!.id as string;
  if (accept) {
    const accepted = await act(callId, callee, "accept");
    if (accepted.status !== 200) throw new Error(`accept ${accepted.status}`);
  }
  return { callId, friendshipId };
}

async function observe(prepare: Prepare, options: Options, ordinary: (setup: Setup) => string, before?: (setup: Setup) => Promise<unknown>) {
  const [a, b] = await s.users(2) as [User, User];
  // The other person's sockets are open before anything starts, as in the app.
  const sockets = new Map<User, Array<Awaited<ReturnType<typeof watch>>>>();
  for (const user of [a, b]) sockets.set(user, [await watch(user, "yaarian.v1"), await watch(user, "yaarian.v2")]);
  const setup = await prepare(a, b);
  const { callId, ender, other } = setup;
  await sleep(250);
  const got: Got = {};
  await before?.(setup);
  const reply = options.act === "block" ? await block(ender, other) : await act(callId, ender, ordinary(setup));
  await sleep(250);
  got.eventsAtOnce = sockets.get(other)!.map((watched) => [...watched.frames]);
  got.get = await http("GET", `/v1/calls/${callId}`, other);
  got.getV2 = await http("GET", `/v1/calls/${callId}`, other, undefined, { "call-view": "2" });
  for (const action of ["accept", "decline", "cancel", "end", "end"]) got[`action ${action}${got[`action ${action}`] ? " again" : ""}`] = await act(callId, other, action);
  if (options.token) got.token = await http("POST", `/v1/calls/${callId}/token`, other);
  got.report = await http("POST", "/v1/reports", other, { targetAccountId: ender.accountId, context: "call", category: "harassment", callId });
  got.settings = await http("GET", "/v1/me/call-settings", other);
  got.blockBack = await block(other, ender);
  got.getAfter = await http("GET", `/v1/calls/${callId}`, other);
  await sleep(250);
  got.eventsLater = sockets.get(other)!.map((watched) => [...watched.frames]);
  got.pushes = pushes.filter((push) => push.account === other.accountId).map(({ kind, payload }) => ({ kind, payload }));
  for (const list of sockets.values()) for (const { socket } of list) socket.close();
  const handles = await suite.pool.query<{ id: string; handle: string }>("SELECT id, handle FROM accounts WHERE id = ANY($1)", [[ender.accountId, other.accountId]]);
  const names = new Map<string, string>([[callId, "CALL"], [ender.accountId, "ENDER"], [other.accountId, "OTHER"],
    ...(setup.friendshipId ? [[setup.friendshipId, "FRIENDSHIP"] as const] : []), ...(setup.requestId ? [[setup.requestId, "REQUEST"] as const] : []),
    ...handles.rows.map((row) => [`"${row.handle}"`, row.id === ender.accountId ? `"HANDLE_ENDER"` : `"HANDLE_OTHER"`] as const)]);
  const row = (await suite.pool.query("SELECT state, end_kind, ended_at IS NOT NULL AS ended_at FROM calls WHERE id = $1", [callId])).rows[0];
  return { other: normal(got, names) as Got, reply: reply.status, replyBody: reply.body, row, callId };
}

const kinds = (frames: unknown) => (frames as unknown[][]).map((list) => list.map((frame) => {
  const { type, reason, closed } = frame as { type?: string; reason?: string; closed?: number };
  return closed ? `closed ${closed}` : reason ? `${type}/${reason}` : type;
}).join(", "));

async function twins(title: string, prepare: Prepare, ordinary: (setup: Setup) => string, options: { token?: boolean; before?: (setup: Setup) => Promise<unknown> } = {}) {
  const left = await observe(prepare, { act: "ordinary", token: options.token }, ordinary, options.before);
  const right = await observe(prepare, { act: "block", token: options.token }, ordinary, options.before);
  const statuses = Object.fromEntries(Object.entries(right.other).filter(([, value]) => (value as { status?: number }).status !== undefined)
    .map(([key, value]) => [key, `${(value as { status: number }).status} ${((value as { body: { state?: string; error?: string } | null }).body?.state ?? (value as { body: { error?: string } | null }).body?.error) ?? ""}`.trim()]));
  process.stdout.write(`\n## ${title}\nordinary act answers ${left.reply}, block answers ${right.reply}; rows ${JSON.stringify(left.row)} / ${JSON.stringify(right.row)}\n` +
    `events v1 | v2: ${kinds(right.other.eventsLater).join(" | ")}\npushes: ${JSON.stringify(right.other.pushes)}\n${JSON.stringify(statuses)}\n`);
  return { left, right };
}

const friend = (accepted: boolean, enderIsCaller: boolean): Prepare => async (a, b) => {
  const setup = await friendCall(a, b, accepted);
  return { ...setup, ender: enderIsCaller ? a : b, other: enderIsCaller ? b : a };
};
const practice = (enderIsCaller: boolean, extra?: (a: User, b: User) => Promise<unknown>, seed: object = {}): Prepare => async (a, b) => {
  await extra?.(a, b);
  const { callId, requestId } = await seedPracticeCall(suite.pool, a.accountId, b.accountId, seed);
  return { callId, requestId, ender: enderIsCaller ? a : b, other: enderIsCaller ? b : a };
};

for (const enderIsCaller of [true, false]) {
  const who = enderIsCaller ? "caller" : "callee";
  test(`friend, accepted, the ${who} ends or blocks`, async () => {
    const { left, right } = await twins(`friend accepted, by ${who}`, friend(true, enderIsCaller), () => "end");
    expect(right.other).toEqual(left.other);
    expect(right.row).toEqual({ state: "ended", end_kind: null, ended_at: false });
  });
  test(`friend, ringing, the ${who} ends or blocks`, async () => {
    const { left, right } = await twins(`friend ringing, by ${who}`, friend(false, enderIsCaller), () => (enderIsCaller ? "cancel" : "decline"));
    expect(right.other).toEqual(left.other);
    expect(right.row).toEqual(left.row);
  });
  test(`practice, the ${who} ends or blocks`, async () => {
    const { left, right } = await twins(`practice, by ${who}`, practice(enderIsCaller), () => "end", { token: true });
    expect(right.other).toEqual(left.other);
    expect(left.row).toEqual({ state: "ended", end_kind: "hangup", ended_at: true });
    expect(right.row).toEqual({ state: "ended", end_kind: "blocked", ended_at: true });
  });
  test(`practice between two friends, the ${who} ends or blocks`, async () => {
    const { left, right } = await twins(`practice between friends, by ${who}`, practice(enderIsCaller, (a, b) => s.callEnabled(a, b)), () => "end", { token: true });
    expect(right.other).toEqual(left.other);
  });
  test(`a ring whose time is over and that no sweep has seen, the ${who} acts`, async () => {
    const over = async ({ callId }: Setup) => suite.pool.query("UPDATE calls SET created_at = clock_timestamp() - interval '61 s', ring_expires_at = clock_timestamp() - interval '1 ms' WHERE id = $1", [callId]);
    const { left, right } = await twins(`ring ran out, by ${who}`, friend(false, enderIsCaller), () => (enderIsCaller ? "cancel" : "decline"), { before: over });
    expect(left.reply).toBe(409);
    expect(left.replyBody).toEqual({ error: "ring_expired" });
    expect(right.other).toEqual(left.other);
  });
  test(`a call past its longest time, the ${who} acts`, async () => {
    const over = async ({ callId }: Setup) => suite.pool.query("UPDATE calls SET created_at = clock_timestamp() - interval '30 h', accepted_at = clock_timestamp() - interval '30 h', ring_expires_at = clock_timestamp() - interval '30 h' + interval '20 s' WHERE id = $1", [callId]);
    const { left, right } = await twins(`friend call past its time, by ${who}`, friend(true, enderIsCaller), () => "end", { before: over });
    expect(right.other).toEqual(left.other);
  });
  test(`a practice call past its planned end, the ${who} acts`, async () => {
    const seed = { createdAt: new Date(Date.now() - 31 * 60_000), acceptedAt: new Date(Date.now() - 30 * 60_000), plannedEndAt: new Date(Date.now() - 10) };
    const { left, right } = await twins(`practice past its end, by ${who}`, practice(enderIsCaller, undefined, seed), () => "end");
    expect(right.other).toEqual(left.other);
    expect(right.row).toEqual({ state: "ended", end_kind: "time_up", ended_at: true });
  });
  test(`LiveKit is down while the ${who} ends or blocks`, async () => {
    closeFails = true;
    try {
      const { left, right } = await twins(`LiveKit down, by ${who}`, friend(true, enderIsCaller), () => "end");
      expect(right.other).toEqual(left.other);
    } finally { closeFails = false; }
  });
}

// The room is still being made: the callee's accept is under way, and the caller ends (their app has seen nothing yet) or blocks.
test("the accept is still making the room when the caller ends or blocks", async () => {
  const run = async (kind: "ordinary" | "block") => {
    const [a, b] = await s.users(2) as [User, User];
    const watched = await watch(b, "yaarian.v1");
    const { callId } = await friendCall(a, b, false);
    let entered!: () => void;
    let release!: () => void;
    const reached = new Promise<void>((resolve) => { entered = resolve; });
    openGate = { entered, released: new Promise<void>((resolve) => { release = resolve; }) };
    const accept = act(callId, b, "accept");
    await reached;
    openGate = undefined;
    const ended = kind === "block" ? block(a, b) : act(callId, a, "end");
    await sleep(300);
    const early = [...watched.frames];
    release();
    const [accepted, reply] = await Promise.all([accept, ended]);
    await sleep(300);
    const after = [await http("GET", `/v1/calls/${callId}`, b), await act(callId, b, "accept"), await act(callId, b, "end")];
    watched.socket.close();
    const names = new Map([[callId, "CALL"], [a.accountId, "A"], [b.accountId, "B"]]);
    const text = normal({ early, accepted, frames: watched.frames, after }, names);
    const flat = JSON.parse(JSON.stringify(text).replaceAll(/fshp_[A-Za-z0-9_-]+/g, "FRIENDSHIP")) as { early: unknown[]; frames: unknown[] };
    return { reply: reply.status, flat };
  };
  const left = await run("ordinary");
  const right = await run("block");
  process.stdout.write(`\n## accept under way: end ${left.reply}, block ${right.reply}; ${JSON.stringify(right.flat).slice(0, 900)}\n`);
  expect(right.flat).toEqual(left.flat);
});

// Row 23: with an open friend request the block also closes it. Only that event may be extra.
for (const enderSent of [true, false]) {
  test(`practice with an open friend request, sent by the ${enderSent ? "ending" : "other"} person`, async () => {
    const pending = (a: User, b: User) => http("POST", "/v1/friend-requests", enderSent ? a : b, { to: (enderSent ? b : a).accountId, introPromptId: "new_here" });
    const { left, right } = await twins(`practice, open friend request sent by ${enderSent ? "ender" : "other"}`, practice(true, pending), () => "end");
    const strip = (frames: unknown) => (frames as Array<Array<{ type?: string }>>).map((list) => list.filter((frame) => frame.type !== "friend.request.updated"));
    for (const key of Object.keys(left.other).filter((name) => !name.startsWith("events"))) expect(right.other[key], key).toEqual(left.other[key]);
    expect(strip(right.other.eventsLater)).toEqual(strip(left.other.eventsLater));
  });
}

// Not in scope until S5b; printed so that the state of this slice is on record.
test("record only: the token route for a friend call", async () => {
  const { left, right } = await twins("friend accepted, with token", friend(true, true), () => "end", { token: true });
  process.stdout.write(`token: ordinary ${JSON.stringify(left.other.token)} / block ${JSON.stringify(right.other.token)}\n`);
  void newOpaqueId; void randomUUID;
});

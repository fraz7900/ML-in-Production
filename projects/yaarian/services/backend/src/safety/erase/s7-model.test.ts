// T-052 S7: twelve people, fixed cases and a seeded random run, over the real routes and the server's own erasing loop
// with ERASING=all. The model, the clock and the commit watcher are in test-s7-model.ts; its header says how time moves.
// A seed by hand: S7_SEED=7. Many seeds: S7_SEEDS=40.
import { randomUUID } from "node:crypto";

import type { HTTPMethods } from "fastify";
import { Pool } from "pg";
import { describe, expect, it, vi } from "vitest";

import { buildApp } from "../../app.js";
import { runSmallCleanOnce } from "../../auth/small-clean.js";
import { mustEndPasses } from "../../calls/must-end.js";
import { expireRingingCalls, reconcileAcceptedCalls } from "../../calls/routes.js";
import { RateLimiter } from "../../limits.js";
import { retryRoomCleanup, type Media } from "../../rooms/media.js";
import type { Services } from "../../services.js";
import { makeInvitation } from "../../staff/codes.js";
import { lift, preserve, suspend } from "../../staff/decide.js";
import { callPeople, type Person } from "../../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../../test-db.js";
import { roomStub } from "../../test-room-media.js";
import { createEraseLoop } from "./loop.js";
import { runEraseCommand } from "./main.js";
import { H, Model, database, type Snap } from "./test-s7-model.js";

const SEEDS = process.env.S7_SEED ? [Number(process.env.S7_SEED)]
  : Array.from({ length: Number(process.env.S7_SEEDS ?? 2) }, (_, i) => i + 1);
const RANDOM_STEPS = 30;
const text = (snap: Snap) => JSON.stringify([...snap].map(([table, rows]) => [table, [...rows].sort()]));
// The rows that are in one of the two and not the same in the other, by name: what a failed comparison shows.
const changes = (was: Snap, is: Snap) => [...was].flatMap(([table, rows]) =>
  [...new Set([...rows.keys(), ...is.get(table)!.keys()])].filter((key) =>
    JSON.stringify(rows.get(key)) !== JSON.stringify(is.get(table)!.get(key)))
    .map((key) => `${table} ${JSON.stringify(rows.get(key))} -> ${JSON.stringify(is.get(table)!.get(key))}`));

async function world(seed: number) {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  const suite = await isolatedDatabase();
  const stuck = new Set<string>();
  const silent = new Set<string>();
  const stub = roomStub();
  const media: Media = { ...stub.media, occupied: async (id) => !silent.has(id),
    close: async (id, ...rest) => { if (stuck.has(id)) throw new Error("stuck"); await stub.media.close(id, ...rest); } };
  // Both switches on, so that friend calls and the v3 consent tables have rows to keep and to erase.
  const config = { ...suite.config, FRIEND_CALLS_ENABLED: true, CONSENT_V3_ENABLED: true };
  const app = buildApp({ ...suite, pool: suite.pool, media, config });
  const eyes = new Pool({ connectionString: suite.config.DATABASE_URL, max: 2 });
  const db = await database(eyes);
  const nobody = new Proxy({}, { get: () => async () => undefined });
  const services = { pool: suite.pool, config, media, delivery: nobody, rate: nobody, warnRoomCleanup: () => undefined } as
    unknown as Services;
  const people = callPeople(app, suite.pool);
  const m = new Model();
  const log: string[] = [];
  const say = () => `seed=${seed} step=${log.length} last=[${log.slice(-10).join("; ")}]`;
  const note = (what: string) => { log.push(`h${m.v.toFixed(1)} ${what}`); };
  const everyone: Person[] = [];
  for (let i = 0; i < 12; i++) everyone.push(await people.person());
  const name = (p: Person) => "ABCDEFGHIJKL"[everyone.indexOf(p)]!;

  const raw = (method: HTTPMethods, url: string, by: Person, payload?: object, headers: object = {}) => app.inject({ method,
    url, ...(payload ? { payload } : {}), headers: { ...headers, authorization: `Bearer ${by.sessionToken}` } });
  async function send(...of: Parameters<typeof raw>) {
    const reply = await raw(...of);
    expect(reply.statusCode, `${say()} ${of[0]} ${of[1]} ${reply.body}`).toBeLessThan(500);
    return reply;
  }
  // Nothing of the app's own is under way any more: what a request left to do after its reply is done.
  async function quiet() {
    for (let idle = 0, tries = 0; idle < 2; tries++) {
      const busy = await eyes.query("SELECT 1 FROM pg_stat_activity WHERE application_name = $1 AND state <> 'idle'",
        [suite.redisPrefix.slice(0, 63)]);
      idle = busy.rowCount ? 0 : idle + 1;
      expect(tries, "the app never came to rest").toBeLessThan(500);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  // ---- the job, watched
  let seen = async () => {};
  const job = db.watched(suite.pool, () => seen());
  const words: string[] = [];
  const heard = new Set<string>();
  const warn = (word: string) => { words.push(word); heard.add(word); };
  const freshLoop = () => createEraseLoop({ pool: job, mode: "all", consentEra: config.CONSENT_ERA, warn,
    pause: async () => undefined });
  let loop = freshLoop();
  const count = { either: 0, commits: 0, sameLoop: 0 };
  async function round() {
    await quiet();
    const going = m.moveLine();
    let last = await db.snap();
    const first = last;
    // What the judge throws is kept and thrown after the round: thrown inside, the loop would catch it and only warn.
    let wrong: unknown;
    seen = async () => {
      const now = await db.snap();
      try { m.judge(last, now, say); } catch (error) { wrong ??= error; }
      last = now;
      count.commits++;
    };
    const failed = () => {
      if (wrong) throw wrong;
      for (const word of ["erase_failed", "small_clean_failed"]) expect(words, say()).not.toContain(word);
    };
    words.length = 0;
    // At rest when a tick changes nothing but the line, which goes on with the clock at every tick.
    const rows = (s: Snap) => text(new Map([...s].filter(([table]) => table !== "erase_line")));
    for (let ticks = 0, before = ""; before !== rows(last); ticks++) {
      expect(ticks, `${say()} the job never came to rest`).toBeLessThan(6);
      before = rows(last);
      await loop.tick();
    }
    if (!going) {
      expect(text(last), `${say()} the job changed something while it waited for the clock`).toBe(text(first));
      expect(words, say()).toContain("erase_waits_for_clock");
    }
    await runSmallCleanOnce(job, warn);
    failed();
    if (going) {
      // At rest, what a server that starts now says. A call never ended is late; one that only room work holds waits.
      words.length = 0;
      await freshLoop().tick();
      failed();
      const late = [...m.calls.values()].some((c) => c.live && m.endedFor(c.pair, H.late));
      // Either word is right for an account that its day finds held by a room or by a code still in its time.
      const open = [...m.deleted].some(([account, at]) => m.v >= at + H.accountLate
        && (m.held(account) || [...m.codes.values()].some((c) => c.after === account)));
      if (late || !open) expect(words.includes("erase_late"), `${say()} erase_late: said, or not said`).toBe(late);
      if ([...m.calls.values()].some((c) => c.held && m.endedFor(c.pair, H.promise))) {
        expect(words, `${say()} a held room and no word`).toContain("erase_waits_for_room");
      }
    }
    seen = async () => {};
    const end = await db.snap();
    expect(text(end), `${say()} a change that no commit showed`).toBe(text(last));
    if (going) count.either = Math.max(count.either, m.due(end, say));
    return end;
  }
  async function clock(hours: number) { await quiet(); await db.move(hours); m.v += hours; note(`clock ${hours}`); }
  // A server that runs: never more than 23 h between two rounds. A fresh loop after a big step, else the same one.
  async function advance(to: number) {
    while (to - m.v > 0.01) {
      const step = Math.min(23, to - m.v);
      if (step > 12) loop = freshLoop(); else count.sameLoop++;
      await clock(step);
      await round();
    }
  }
  // Every time at which the model says something becomes possible or due: half an hour before and after.
  const marks = () => [
    ...[...m.pairs.values()].flatMap((p) => p.ended === undefined ? [] : [H.erase, H.promise].map((h) => p.ended! + h)),
    ...[...m.requests.values()].flatMap((at) => [at + H.request, at + H.requestLate]),
    ...[...m.deleted.values()].flatMap((at) => [H.small, H.smallLate, H.profile, H.day30].map((h) => at + h)),
    ...[...m.codes.values()].flatMap((c) => [c.expires + H.small, c.expires + H.smallLate]),
  ].flatMap((at) => [at - 0.5, at + 0.5]).sort((a, b) => a - b);
  async function runOut() {
    for (let next; (next = marks().find((at) => at > m.v + 0.2)) !== undefined;) await advance(next);
  }

  // ---- the acts
  const staff = { pool: suite.pool, delivery: services.delivery };
  async function request(a: Person, b: Person, answer?: "accept" | "decline" | "cancel") {
    note(`${name(a)} asks ${name(b)} ${answer ?? ""}`);
    const reply = await send("POST", "/v1/friend-requests", a, { to: b.accountId, introPromptId: "new_here" });
    if (reply.statusCode !== 201) return undefined;
    const { id } = reply.json<{ id: string }>();
    m.requests.set(id, m.v);
    if (!answer) return { id };
    const done = await send("POST", `/v1/friend-requests/${id}/actions`, answer === "cancel" ? a : b,
      { requestId: id, action: answer });
    const friendship = done.json<{ friendship?: { id: string } }>().friendship?.id;
    if (friendship) m.pairs.set(friendship, { a: a.accountId, b: b.accountId });
    return { id, friendship };
  }
  const message = (by: Person, f: string, words = "hello") =>
    send("POST", `/v1/friendships/${f}/messages`, by, { friendshipId: f, text: words });
  const consent = (by: Person, f: string, enabled: boolean) =>
    send("PUT", `/v1/friendships/${f}/call-consent`, by, { friendshipId: f, enabled });
  async function friends(a: Person, b: Person) {
    const f = (await request(a, b, "accept"))!.friendship!;
    for (let i = 0; i < 5; i++) for (const by of [a, b]) await message(by, f);
    for (const by of [a, b]) expect((await consent(by, f, true)).statusCode, say()).toBe(200);
    return f;
  }
  async function v3(by: Person, f: string, enabled: boolean) {
    const path = `/v3/friendships/${f}/call-consent`;
    const writer = randomUUID();
    const offer = await send("GET", path, by, undefined, { "consent-writer": writer });
    const { era = 1, ownVersion = 0 } = offer.json<{ offer?: { era: number; ownVersion: number } }>().offer ?? {};
    return send("PUT", path, by, { friendshipId: f, enabled, writer, op: randomUUID(), writeSeq: 1, base: ownVersion, era });
  }
  async function block(a: Person, b: Person) {
    note(`${name(a)} blocks ${name(b)}`);
    if ((await send("POST", "/v1/blocks", a, { accountId: b.accountId })).statusCode === 204) {
      m.endBetween(a.accountId, b.accountId);
    }
  }
  async function remove(who: Person) {
    note(`${name(who)} deletes`);
    expect((await send("DELETE", "/v1/account", who)).statusCode, say()).toBe(200);
    m.remove(who.accountId);
  }
  const suspended = async (who: Person) => {
    note(`staff suspend ${name(who)}`);
    return (await suspend(staff, "s7", who.accountId, { reason: "rules", until: "until_lifted" })).answer;
  };
  const lifted = async (who: Person) => { note(`staff lift ${name(who)}`); return (await lift(staff, "s7", who.accountId)).answer; };

  type Way = "decline" | "cancel" | "rang out" | "hangup" | "lost" | "stuck" | "block" | "delete" | "suspend";
  async function call(f: string, caller: Person, callee: Person, way: Way) {
    const reply = await send("POST", "/v1/calls", caller, { friendshipId: f });
    note(`${name(caller)} calls ${name(callee)}: ${way} (${reply.statusCode})`);
    if (reply.statusCode !== 201) return undefined;
    const { id } = reply.json<{ id: string }>();
    m.calls.set(id, { pair: f });
    const action = async (by: Person, what: string) => expect((await send("POST", `/v1/calls/${id}/actions`, by,
      { callId: id, action: what })).statusCode, `${say()} ${what}`).toBe(200);
    if (way === "decline") await action(callee, "decline");
    if (way === "cancel") await action(caller, "cancel");
    if (way === "rang out") { await clock(0.02); await expireRingingCalls(services); }
    if (way === "block") await block(callee, caller);
    if (way === "delete") await remove(callee);
    if (way === "suspend") {
      expect(await suspended(callee), say()).toBe("done");
      await mustEndPasses(services, new AbortController().signal)();
      expect(await lifted(callee), say()).toBe("done");
    }
    if (way === "hangup" || way === "lost" || way === "stuck") await action(callee, "accept");
    if (way === "hangup") await action(caller, "end");
    if (way === "lost") { silent.add(id); await clock(2.1); await reconcileAcceptedCalls(services); }
    if (way === "stuck") { stuck.add(id); m.calls.get(id)!.held = true; return id; }
    await retryRoomCleanup(services);
    const [row] = (await eyes.query("SELECT state FROM calls WHERE id = $1", [id])).rows;
    expect(["declined", "cancelled", "expired", "ended"], `${say()} the call did not end`).toContain(row.state);
    return id;
  }
  async function code(after: Person | undefined, days: number) {
    const before = await db.snap();
    const made = await makeInvitation(staff, "s7", { days, after: after?.accountId ?? "nobody" });
    note(`staff make a code after ${after ? name(after) : "nobody"} (${made.answer})`);
    for (const [key] of (await db.snap()).get("invitations")!) {
      if (!before.get("invitations")!.has(key)) m.codes.set(key, { expires: m.v + days * 24, after: after?.accountId ?? null });
    }
  }

  // §2 to §5: after an end nothing new is written between the two, except a block and a report (479).
  async function probe(me: Person, other: Person, f: string, receipt = `cr1_${"A".repeat(342)}`) {
    await quiet();
    note(`${name(me)} tries everything towards ${name(other)}`);
    const before = await db.snap();
    const calls = [...m.calls].filter(([, c]) => c.pair === f).map(([id]) => id);
    const asked = [...before.get("friend_requests")!.values()].filter((r) =>
      [r.sender, r.recipient].sort().join() === [me.accountId, other.accountId].sort().join()).map((r) => r.id as string);
    const chat = `/v1/friendships/${f}/messages`;
    const writer = randomUUID();
    const ordered = { friendshipId: f, writer, writeSeq: 1, base: 0, era: 1 };
    const talk = `treq_${"a".repeat(22)}`;
    const tries: Parameters<typeof raw>[] = [
      ["POST", "/v1/friend-requests", me, { to: other.accountId, introPromptId: "new_here" }],
      ...asked.flatMap((id) => ["accept", "decline", "cancel"].map((action): Parameters<typeof raw> =>
        ["POST", `/v1/friend-requests/${id}/actions`, me, { requestId: id, action }])),
      ["GET", chat, me], ["POST", chat, me, { friendshipId: f, text: "late" }],
      ...[true, false].map((enabled): Parameters<typeof raw> =>
        ["PUT", `/v1/friendships/${f}/call-consent`, me, { friendshipId: f, enabled }]),
      ["GET", `/v1/friendships/${f}/call-consent`, me], ["GET", `/v2/friendships/${f}/call-consent`, me],
      ["PUT", `/v2/friendships/${f}/call-consent`, me, { friendshipId: f, enabled: true }],
      ["POST", `/v2/friendships/${f}/call-consent/confirm`, me, { receipt }],
      ["GET", `/v3/friendships/${f}/call-consent`, me, undefined, { "consent-writer": writer }],
      ...[true, false].map((enabled): Parameters<typeof raw> =>
        ["PUT", `/v3/friendships/${f}/call-consent`, me, { ...ordered, enabled, op: randomUUID() }]),
      ["POST", `/v3/friendships/${f}/call-consent/confirm`, me, { receipt }],
      ["POST", "/v1/calls", me, { friendshipId: f }],
      ...calls.flatMap((id): Parameters<typeof raw>[] => [["POST", `/v1/calls/${id}/token`, me],
        ...["accept", "decline", "cancel", "end"].map((action): Parameters<typeof raw> =>
          ["POST", `/v1/calls/${id}/actions`, me, { callId: id, action }])]),
      ["POST", "/v1/talk-requests", me,
        { to: other.accountId, language: "en", promptId: "new_here", idempotencyKey: randomUUID() }],
      ...["accept", "decline", "cancel"].map((action): Parameters<typeof raw> =>
        ["POST", `/v1/talk-requests/${talk}/actions`, me, { requestId: talk, action }]),
    ];
    // All at once; what answers 503 (v3's 2 s deadline) is asked again alone, so that every route is seen to answer.
    const replies = await Promise.all(tries.map((of) => raw(...of)));
    // But an action on a call whose room cannot be closed (the stub's stuck room) may say 503: nothing is written either way.
    const unclosable = calls.filter((id) => m.calls.get(id)!.held);
    for (const [i, of] of tries.entries()) {
      if (replies[i]!.statusCode >= 500 && !unclosable.some((id) => String(of[1]).includes(id))) await send(...of);
    }
    await quiet();
    const after = await db.snap();
    expect(changes(before, after), `${say()} something new between two after their end`).toEqual([]);
    // The two that §5 lets through. A report writes its own table and no other, and a message only within the 48 h; a block
    // writes its row, and what a block removes of the two: the friendship is marked removed and their consent rows go.
    const reported = [...after.get("messages")!.values()].find((row) => row.friendship_id === f && row.sender === other.accountId);
    const only = async (table: string, what: () => Promise<unknown>) => {
      const was = await db.snap();
      await what();
      await quiet();
      const is = await db.snap();
      is.set(table, was.get(table)!);
      const removal = (change: string) => table === "blocks" && change.includes(f)
        && (/^consents .* -> undefined$/.test(change) || /^friendships .*"removed_at":null.* -> (?!.*"removed_at":null)/.test(change));
      expect(changes(was, is).filter((change) => !removal(change)), `${say()} wrote outside ${table}`).toEqual([]);
    };
    if (reported) {
      await only("reports", async () => {
        const reply = await send("POST", "/v1/reports", me, { targetAccountId: other.accountId, context: "chat",
          category: "spam_or_scam", messageId: reported.id });
        expect(reply.statusCode, `${say()} reporting a message by the line`).toBe(m.pairs.get(f)!.ended! >= m.line ? 204 : 404);
      });
    }
    await only("blocks", () => send("POST", "/v1/blocks", me, { accountId: other.accountId }));
  }
  const close = async () => {
    try { await app.close(); await eyes.end(); } finally { await suite.close(); vi.restoreAllMocks(); }
  };
  return { suite, app, eyes, db, m, say, note, everyone, name, send, quiet, round, clock, advance, runOut, count, words,
    heard, newLoop: () => { loop = freshLoop(); }, request, message, consent, friends, v3, block, remove, suspended,
    lifted, call, code, probe, staff, close };
}

// Every route of the running app that is not a read, by who it writes for.
const TRIED = ["/v1/blocks", "/v1/calls", "/v1/calls/:callId/actions", "/v1/calls/:callId/token", "/v1/friend-requests",
  "/v1/friend-requests/:id/actions", "/v1/friendships/:id/call-consent", "/v1/friendships/:id/messages", "/v1/reports",
  "/v1/talk-requests", "/v1/talk-requests/:id/actions", "/v2/friendships/:id/call-consent",
  "/v2/friendships/:id/call-consent/confirm", "/v3/friendships/:id/call-consent",
  "/v3/friendships/:id/call-consent/confirm"];
// One's own account, session and settings, and LiveKit's webhook: none names a second person.
const OWN = ["/v1/account", "/v1/accounts", "/v1/session", "/v1/session/renew", "/v1/me/profile", "/v1/me/call-settings",
  "/v1/me/practice", "/livekit/webhook"];
function writeRoutes(tree: string) {
  const path: string[] = [];
  return tree.split("\n").flatMap((line) => {
    const found = /^((?:[│ ] {3})*)[├└]── (\S+)(?: \(([^)]*)\))?/.exec(line);
    if (!found) return [];
    path.length = found[1]!.length / 4;
    path.push(found[2]!);
    return /POST|PUT|PATCH|DELETE/.test(found[3] ?? "") ? [path.join("").replace(/(.)\/$/, "$1")] : [];
  });
}

describe.skipIf(skipDbTests)("T-052 S7: the model of the erasing job", () => {
  it.each(SEEDS)("seed %i keeps what must stay and erases what is due, and no earlier", async (seed) => {
    const w = await world(seed);
    const { m, say, everyone, eyes } = w;
    const [A, B, C, D, E, F, G, HH, I, J, K, L] = everyone as [Person, Person, Person, Person, Person, Person, Person,
      Person, Person, Person, Person, Person];
    const rows = async (query: string, values: unknown[] = []) => (await eyes.query(query, values)).rows;
    try {
      // ---- the fixed cases
      const ab = await w.friends(A, B);
      expect((await w.v3(A, ab, true)).statusCode, say()).toBe(200);
      await w.call(ab, A, B, "hangup");
      const cd = await w.friends(C, D);
      await w.call(cd, C, D, "decline");
      await w.call(cd, D, C, "cancel");
      const receipt = (await w.send("GET", `/v2/friendships/${cd}/call-consent`, C)).json<{ receipt: string }>().receipt;
      const ef = await w.friends(E, F);
      const heldCall = (await w.call(ef, F, E, "stuck"))!;
      const gh = await w.friends(G, HH);
      const reportedCall = (await w.call(gh, HH, G, "hangup"))!;
      const said = (await rows("SELECT id FROM messages WHERE friendship_id = $1 AND sender = $2", [gh, HH.accountId]))[0].id;
      for (const what of [{ context: "chat", messageId: said }, { context: "call", callId: reportedCall }]) {
        const reply = await w.send("POST", "/v1/reports", G, { targetAccountId: HH.accountId, category: "harassment", ...what });
        expect(reply.statusCode, say()).toBe(204);
      }
      const [{ id: kept }] = await rows("SELECT id FROM reports WHERE call_id = $1", [reportedCall]);
      expect((await preserve(w.staff, "s7", kept)).answer, say()).toBe("done");
      const ij = await w.friends(I, J);
      await w.call(ij, I, J, "rang out");
      await w.call(ij, J, I, "lost");
      const kl = await w.friends(K, L);
      await w.call(kl, L, K, "suspend");
      await w.request(A, C);
      await w.request(B, D, "decline");
      await w.request(E, G, "cancel");
      await w.clock(1);
      await w.call(cd, D, C, "block");
      await w.probe(C, D, cd, receipt);
      await w.round();
      await w.clock(1);
      await w.remove(A);                       // both of a pair delete: B does later
      await w.probe(B, A, ab);
      await w.remove(E);                       // the room of their call never settles
      await w.probe(F, E, ef);
      expect(await w.suspended(HH), say()).toBe("done");
      await w.remove(HH);                      // deletes while suspended; the call of theirs is the reported one
      expect(await w.lifted(HH), say()).toBe("done");
      await w.probe(G, HH, gh);
      await w.call(kl, L, K, "delete");
      await w.probe(L, K, kl);
      await w.code(undefined, 1);
      await w.code(A, 40);                     // still in its time on day 30
      await w.round();

      // ---- the rest is random: who acts, how, and how much time goes by. I and J stay a living pair.
      let state = seed >>> 0;
      const random = (below: number) => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = Math.imul(state ^ (state >>> 15), state | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return (((t ^ (t >>> 14)) >>> 0) / 4294967296 * below) | 0;
      };
      const living = () => everyone.filter((p) => !m.deleted.has(p.accountId));
      const pick = <T,>(from: T[]) => from[random(from.length)]!;
      const open = () => [...m.pairs].filter(([, p]) => p.ended === undefined && p.a !== I.accountId);
      const barred: Person[] = [];
      let removals = 0;
      for (let step = 0; step < RANDOM_STEPS; step++) {
        const [a, b] = [pick(living()), pick(living())];
        const pair = open().length ? pick(open()) : undefined;
        const [x, y] = pair ? [pair[1].a, pair[1].b].map((id) => everyone.find((p) => p.accountId === id)!) : [];
        const staying = a === I || a === J;
        const act = random(10);
        if (act === 0 && a !== b && !(staying && (b === I || b === J))) {
          await w.request(a, b, pick(["accept", "accept", "decline", "cancel", undefined]));
        } else if (act === 1 && pair) { w.note(`${w.name(x!)} writes`); await w.message(x!, pair[0]); }
        else if (act === 2 && pair) { w.note(`${w.name(x!)} switches consent`); await w.consent(x!, pair[0], random(2) === 0); }
        else if (act === 3 && pair) {
          for (let i = 0; i < 5; i++) for (const by of [x!, y!]) await w.message(by, pair[0]);
          for (const by of [x!, y!]) await w.consent(by, pair[0], true);
          await w.call(pair[0], x!, y!, pick(["decline", "cancel", "rang out", "hangup", "lost"]));
        } else if (act === 4 && pair && random(3) === 0) { await w.block(x!, y!); await w.probe(x!, y!, pair[0]); }
        else if (act === 5 && !staying && removals < 2 && !barred.includes(a) && random(3) === 0) { removals++; await w.remove(a); }
        else if (act === 6 && !staying && barred.length === 0) { if (await w.suspended(a) === "done") barred.push(a); }
        else if (act === 7 && barred.length) { await w.lifted(barred.pop()!); }
        else await w.advance(m.v + 1 + random(20));
        await w.round();
      }
      for (const who of barred) expect(await w.lifted(who), say()).toBe("done");

      // ---- the clock. Ahead by 23 h the job goes on; by 25 h it waits until a person says so; back by 25 h it waits.
      const late = (await w.request(B, C, "accept"))?.friendship ?? (await w.friends(F, J));
      const [one, two] = [m.pairs.get(late)!.a, m.pairs.get(late)!.b].map((id) => everyone.find((p) => p.accountId === id)!);
      await w.message(one!, late);
      await w.round();
      await w.clock(23);
      w.newLoop();
      await w.round();
      await w.block(one!, two!);
      await w.advance(m.v + 30);
      await w.clock(25);
      w.newLoop();
      const stored = async () => (await rows("SELECT line FROM erase_line"))[0].line.getTime() as number;
      const lineBefore = await stored();
      await w.round();                          // waits: round() checks that the job changed nothing, and its word
      expect(await stored(), `${say()} the line moved without go-on`).toBe(lineBefore);
      const out: string[] = [];
      expect(await runEraseCommand(w.suite.pool, ["go-on", "--yes"], (line) => out.push(line)), `${say()} ${out}`).toBe(0);
      expect(m.moveLine(true)).toBe(true);
      expect(Math.abs(Date.now() - H.erase * 3_600_000 - await stored()), say()).toBeLessThan(300_000);
      await w.round();
      expect(await rows("SELECT id FROM messages WHERE friendship_id = $1", [late]), `${say()} go-on`).toEqual([]);
      await w.clock(-25);
      w.newLoop();
      await w.round();
      await w.probe(one!, two!, late);          // nothing ended or erased opens again
      await w.clock(25);
      await w.round();

      // ---- the later deletions, then every boundary the model knows
      if (!m.deleted.has(B.accountId)) await w.remove(B);
      await w.advance(m.v + 40);
      if (!m.deleted.has(D.accountId)) await w.remove(D);   // deletes after having blocked
      await w.round();
      await w.runOut();
      const end = await w.round();

      // ---- the end
      expect(w.count.sameLoop, "no round with the same loop across a step of time").toBeGreaterThan(0);
      expect(w.count.commits, "the watcher saw no commit").toBeGreaterThan(50);
      expect(w.count.either, "the model never had an 'either'").toBeGreaterThan(0);
      expect(m.due(end, say), `${say()} still 'either' after the last boundary`).toBeGreaterThanOrEqual(0);
      const shell = new Set<string>();
      for (const [account] of m.deleted) {
        const row = end.get("accounts")!.get(account)!;
        expect(row.profile_erased_at, `${say()} no profile step`).not.toBeNull();
        expect([row.interests, row.languages, row.bio, row.quiet_hours, row.client_version, row.email_confirmed_at,
          row.terms_version], `${say()} the shell`).toEqual([[], [], "", null, null, null, null]);
        shell.add(JSON.stringify([row.declared_adult, row.age_assurance, row.receive_calls, row.practice_requests,
          row.call_settings_revision, row.profile_set]));
        if (m.held(account)) expect(row.erased_at, `${say()} finished while a room is open`).toBeNull();
        else {
          expect(row.erased_at, `${say()} not finished: ${m.left(account, end)}`).not.toBeNull();
          expect(m.left(account, end), say()).toEqual([]);
        }
      }
      expect(shell.size, `${say()} one fixed value for all`).toBe(1);
      expect(m.held(E.accountId), say()).toBe(true);
      expect([end.get("calls")!.has(heldCall), end.get("friendships")!.has(ef)], `${say()} held`).toEqual([true, true]);
      expect([...w.heard], say()).toContain("erase_waits_for_room");
      expect(end.get("calls")!.has(reportedCall), say()).toBe(false);
      const [facts] = await rows("SELECT call_kind, call_answered, call_caller, call_at, preserved FROM reports WHERE id = $1",
        [kept]);
      expect([facts.call_kind, facts.call_answered, facts.call_caller, facts.call_at !== null, facts.preserved],
        `${say()} the facts of the reported call`).toEqual(["friend", true, HH.accountId, true, true]);
      expect(end.get("friendships")!.get(ij)!.consent_confirmed_value_a, `${say()} the living pair`).not.toBeUndefined();
      expect((await rows("SELECT count(*)::int AS n FROM consents WHERE friendship_id = $1", [ij]))[0].n, say()).toBe(2);
      expect([...end.get("messages")!.values()].filter((r) => r.friendship_id === ij).length, say()).toBe(10);
      expect(end.get("invitations")!.size, `${say()} codes`).toBe(0);

      const routes = writeRoutes(w.app.printRoutes({ commonPrefix: false }));
      expect(routes, "the route tree was not read").toContain("/v1/calls/:callId/token");
      expect(routes.filter((route) => !TRIED.includes(route) && !OWN.includes(route)), "a write route nobody tries").toEqual([]);
    } catch (error) {
      if (error instanceof Error && !error.message.includes("seed=")) error.message = `${say()}\n${error.message}`;
      throw error;
    } finally {
      await w.close();
    }
  }, 600_000);

  it("says late for a call of an ended pair that is still live 60 h on, whatever stands in the room tables", async () => {
    const w = await world(0);
    try {
      const [A, B] = w.everyone as [Person, Person];
      const ab = await w.friends(A, B);
      const id = (await w.call(ab, A, B, "hangup"))!;
      await w.block(A, B);
      // No route leaves a call live after a block: the ending is made lost by hand.
      await w.eyes.query("UPDATE calls SET state = 'accepted', ended_at = NULL, end_kind = NULL WHERE id = $1", [id]);
      w.m.calls.get(id)!.live = true;
      await w.advance(w.m.v + 61);
      // And a room event that has just arrived stands for the call.
      await w.eyes.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid)
        VALUES ('s7-fresh', 'room_started', extract(epoch FROM now())::bigint, $1, 'RM_s7')`, [id]);
      w.note("a fresh room event for the live call");
      await w.round();
    } finally {
      await w.close();
    }
  }, 60_000);
});

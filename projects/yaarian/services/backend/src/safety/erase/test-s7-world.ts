// T-052 S7: one world of twelve people for s7-model.test.ts: the running app, the server's own erasing loop watched at
// every commit, and the acts over the real routes and staff functions, each of which tells the model what happened.
import { randomUUID } from "node:crypto";

import type { HTTPMethods } from "fastify";
import { Pool } from "pg";
import { expect, vi } from "vitest";

import { buildApp } from "../../app.js";
import { runSmallCleanOnce } from "../../auth/small-clean.js";
import { mustEndPasses } from "../../calls/must-end.js";
import { expireRingingCalls, reconcileAcceptedCalls } from "../../calls/routes.js";
import { RateLimiter } from "../../limits.js";
import { retryRoomCleanup, type Media } from "../../rooms/media.js";
import type { Services } from "../../services.js";
import { makeInvitation } from "../../staff/codes.js";
import { lift, suspend } from "../../staff/decide.js";
import { callPeople, type Person } from "../../test-call-ends.js";
import { isolatedDatabase } from "../../test-db.js";
import { roomStub } from "../../test-room-media.js";
import { createEraseLoop } from "./loop.js";
import { journal, written, type Write } from "./test-s7-journal.js";
import { H, Model, database, type Snap } from "./test-s7-model.js";

const text = (snap: Snap) => JSON.stringify([...snap].map(([table, rows]) => [table, [...rows].sort()]));

export async function world(seed: number) {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  const suite = await isolatedDatabase();
  const stuck = new Set<string>();
  const silent = new Set<string>();
  const stub = roomStub();
  const media: Media = { ...stub.media, occupied: async (id) => !silent.has(id),
    close: async (id, ...rest) => { if (stuck.has(id)) throw new Error("stuck"); await stub.media.close(id, ...rest); } };
  // Both switches on, so that friend calls and the v3 consent tables have rows to keep and to erase.
  const config = { ...suite.config, FRIEND_CALLS_ENABLED: true, CONSENT_V3_ENABLED: true, ERASING: "all" as const };
  const app = buildApp({ ...suite, pool: suite.pool, media, config });
  const eyes = new Pool({ connectionString: suite.config.DATABASE_URL, max: 2 });
  const db = await database(eyes);
  const writes = await journal(eyes);           // after the app has started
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
  let seen: (blind?: string) => Promise<void> = async () => {};
  const job = db.watched(suite.pool, (blind) => seen(blind));
  const words: string[] = [];
  const heard = new Set<string>();
  const warn = (word: string) => { words.push(word); heard.add(word); };
  const freshLoop = () => createEraseLoop({ pool: job, mode: config.ERASING, consentEra: config.CONSENT_ERA, warn,
    pause: async () => undefined });
  let loop = freshLoop();
  const count = { either: 0, commits: 0, sameLoop: 0 };
  async function round() {
    await quiet();
    const going = m.moveLine();
    let last = await db.snap();
    const first = last;
    // How often the job finds a row that it may erase now and need not yet: without any, "may" was never put to it.
    if (going) count.either += m.due(first, say, false).length;
    // What the judge throws is kept and thrown after the round: thrown inside, the loop would catch it and only warn.
    let wrong: unknown;
    seen = async (blind) => {
      const now = await db.snap();
      if (blind) wrong ??= new Error(`${say()} ${blind}`);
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
      // At rest, what a server that starts now says; it asks its questions before it works, so the rows are read first.
      // §3: "erase_late (a chat 60 hours after its end; an account 24 hours before its day)": no exception for an
      // account, so a held room adds its own word and takes none away. A call that only room work holds waits.
      const asked = await db.snap();
      words.length = 0;
      await freshLoop().tick();
      failed();
      const late = [...m.calls.values()].some((c) => c.live && m.endedFor(c.pair, H.late))
        || [...m.deleted].some(([account, at]) => m.v >= at + H.accountLate - 0.001    // the hours are sums of fractions
          && asked.get("accounts")!.get(account)!.erased_at === null);
      expect(words.includes("erase_late"), `${say()} erase_late: said, or not said`).toBe(late);
      if ([...m.calls.values()].some((c) => c.held && m.endedFor(c.pair, H.promise))) {
        expect(words, `${say()} a held room and no word`).toContain("erase_waits_for_room");
      }
    }
    seen = async () => {};
    const end = await db.snap();
    expect(text(end), `${say()} a change that no commit showed`).toBe(text(last));
    if (going) m.due(end, say);
    return end;
  }
  // A command run by hand, under the same watch: every write of it may move the line on and change nothing else.
  async function onlyTheLine(run: (pool: Pool) => Promise<unknown>) {
    await quiet();
    const mark = await writes.mark();
    const wrong: string[] = [];
    seen = async (blind) => { if (blind) wrong.push(blind); };
    await run(job);
    seen = async () => {};
    const onward = (w: Write) => w.t === "erase_line" && w.op === "UPDATE" && w.onward === true;
    wrong.push(...written((await writes.since(mark)).filter((w) => !onward(w))));
    expect(wrong, `${say()} more than the line changed, or the line went back`).toEqual([]);
  }
  async function clock(hours: number) {
    await quiet();
    const mark = await writes.mark();
    await db.move(hours);
    expect(await writes.since(mark), `${say()} moving the time wrote into the journal`).toEqual([]);
    m.v += hours;
    note(`clock ${hours}`);
  }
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
    ...[...m.deleted.values()].flatMap((at) => [H.small, H.profile, H.day30].map((h) => at + h)),
    ...[...m.codes.values()].map((c) => c.expires + H.small),
  ].flatMap((at) => [at - 0.5, at + 0.5]).sort((a, b) => a - b);
  async function runOut() {
    for (let next; (next = marks().find((at) => at > m.v + 0.2)) !== undefined;) await advance(next);
  }

  // ---- the acts
  const staff = { pool: suite.pool, delivery: services.delivery };
  // A saved profile, so that there is something to empty.
  async function profile(who: Person) {
    const saved = await send("PUT", "/v1/me/profile", who, { interests: ["chess"], languages: ["en"], bio: "I like chess" });
    expect(saved.statusCode, `${say()} ${saved.body}`).toBe(200);
  }
  // `ask_song` opens an accepted chat with a question (the `opener_*` columns); `new_here` with none.
  async function request(a: Person, b: Person, answer?: "accept" | "decline" | "cancel", introPromptId = "new_here") {
    note(`${name(a)} asks ${name(b)} ${answer ?? ""}`);
    const reply = await send("POST", "/v1/friend-requests", a, { to: b.accountId, introPromptId });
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
  async function friends(a: Person, b: Person, introPromptId?: string) {
    const f = (await request(a, b, "accept", introPromptId))!.friendship!;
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
  // What each way leaves stored; a stuck call is accepted and stays so until something ends it.
  const OUTCOME: Record<Way, string> = { decline: "declined", cancel: "cancelled", "rang out": "expired",
    hangup: "ended", lost: "ended", stuck: "accepted", block: "declined", delete: "declined", suspend: "declined" };
  const stateOf = async (id: string) => (await eyes.query("SELECT state FROM calls WHERE id = $1", [id])).rows[0]?.state;
  // `sure`: the call must come to be. The random run passes false, as consent or an end may rightly refuse it there.
  async function call(f: string, caller: Person, callee: Person, way: Way, sure = true) {
    const reply = await send("POST", "/v1/calls", caller, { friendshipId: f });
    note(`${name(caller)} calls ${name(callee)}: ${way} (${reply.statusCode})`);
    if (sure) expect(reply.statusCode, `${say()} no call: ${reply.body}`).toBe(201);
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
    if (way === "hangup" || way === "lost" || way === "stuck") {
      await action(callee, "accept");
      // Room tokens, so that the call has participants to keep and to erase.
      for (const by of [caller, callee]) {
        expect((await send("POST", `/v1/calls/${id}/token`, by)).statusCode, `${say()} no token`).toBe(200);
      }
      const joined = await eyes.query("SELECT 1 FROM call_participants WHERE call_id = $1", [id]);
      expect(joined.rowCount, `${say()} no participants`).toBeGreaterThan(0);
    }
    if (way === "hangup") await action(caller, "end");
    if (way === "lost") { silent.add(id); await clock(2.1); await reconcileAcceptedCalls(services); }
    if (way === "stuck") { stuck.add(id); m.calls.get(id)!.held = true; } else await retryRoomCleanup(services);
    expect(await stateOf(id), `${say()} the call did not end as meant: ${way}`).toBe(OUTCOME[way]);
    return id;
  }
  // The room of a held call closes at last.
  async function settle(id: string) {
    note("the stuck room settles");
    stuck.delete(id);
    await retryRoomCleanup(services);
    m.calls.get(id)!.held = false;
  }
  async function code(after: Person | undefined, days: number) {
    const before = await db.snap();
    const made = await makeInvitation(staff, "s7", { days, after: after?.accountId ?? "nobody" });
    note(`staff make a code after ${after ? name(after) : "nobody"} (${made.answer})`);
    for (const [key] of (await db.snap()).get("invitations")!) {
      if (!before.get("invitations")!.has(key)) m.codes.set(key, { expires: m.v + days * 24, after: after?.accountId ?? null });
    }
  }

  // What the probes truly sent: before or after the chat of the pair was erased, the method and the route.
  const sent = new Set<string>();
  let unmarked = 0;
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
    const phase = before.get("friendships")!.get(f)?.chat_erased_at === null ? "before" : "after";
    const tried = (method: string, url: string) =>
      sent.add(`${phase} ${method} ${url.replace(/\/(?:fshp|call|freq|treq)_[^/]+/g, "/:id")}`);
    // Once the chat is erased a call of theirs can no longer be reported either: it is past the 48 h.
    const oldCall = phase === "after" ? calls.slice(0, 1) : [];
    const tries: Parameters<typeof raw>[] = [
      ...oldCall.map((callId): Parameters<typeof raw> => ["POST", "/v1/reports", me,
        { targetAccountId: other.accountId, context: "call", category: "spam_or_scam", callId }]),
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
        { to: other.accountId, kind: "practice", language: "en", promptId: "practice_short", idempotencyKey: randomUUID() }],
      ...["accept", "decline", "cancel"].map((action): Parameters<typeof raw> =>
        ["POST", `/v1/talk-requests/${talk}/actions`, me, { requestId: talk, action }]),
    ];
    // v3 answers after a fixed 2 s, so its requests start 100 ms apart and overlap; the rest go one after another. An
    // action on a call whose room cannot be closed (the stub's stuck room) may say 503: nothing is written either way.
    const slow = tries.filter((of) => String(of[1]).startsWith("/v3/"));
    const unclosable = calls.filter((id) => m.calls.get(id)!.held);
    const later: ReturnType<typeof send>[] = [];
    // The journal stays empty from the first try to the last answer. Looked at after each attempt, to name it; a write
    // may still come late, so the look after every answer is the one that decides.
    const mark = await writes.mark();
    const nothing = async (at: string) => {
      await quiet();
      expect(written(await writes.since(mark)), `${say()} something new between two after their end${at}`).toEqual([]);
    };
    const nothingNew = async (of: Parameters<typeof raw>) => {
      tried(of[0], String(of[1]));
      await nothing(`: ${of[0]} ${of[1]}`);
    };
    const valid = (reply: { body: string }) => expect(reply.body, `${say()} a try that is no valid request`)
      .not.toContain("invalid_request");
    try {
      for (const of of slow) {
        later.push(send(...of));
        await new Promise((resolve) => setTimeout(resolve, 100));
        await nothingNew(of);
      }
      for (const of of tries.filter((of) => !slow.includes(of))) {
        valid(unclosable.some((id) => String(of[1]).includes(id)) ? await raw(...of) : await send(...of));
        await nothingNew(of);
      }
    } finally {
      await Promise.allSettled(later);        // none is left to fail by itself when a look above has thrown
    }
    (await Promise.all(later)).forEach(valid);
    await nothing("");
    // The two that §5 lets through. A report adds rows to its own table and writes nothing else, and takes a message only
    // within the 48 h; a block writes its own table and what a block removes of the two: the friendship is marked removed
    // and their consent rows go. A removal of the friendship (T-027) may write that second part and nothing else: a pair
    // ended by an account that closed still has its row unmarked. In the row, removed_at is the one column that changes.
    const reported = [...before.get("messages")!.values()].find((row) => row.friendship_id === f && row.sender === other.accountId);
    const removal = (w: Write) => w.t === "consents" ? w.op === "DELETE" && w.was.friendship_id === f
      : w.t === "friendships" && w.op === "UPDATE" && w.was.id === f && w.was.removed_at === null && w.became.removed_at !== null
        && JSON.stringify({ ...w.became, removed_at: null }) === JSON.stringify(w.was);
    const only = async (table: "reports" | "blocks" | "friendships", what: () => Promise<unknown>) => {
      const from = await writes.mark();
      await what();
      await quiet();
      // F-T-052-2316: the block that goes in is the block of this call.
      const block = (w: Write) => w.became.blocker === me.accountId && w.became.target === other.accountId;
      const allowed = (w: Write) => (w.t === table && w.op === "INSERT" && (table === "reports" || block(w)))
        || (table !== "reports" && removal(w));
      expect(written((await writes.since(from)).filter((w) => !allowed(w))), `${say()} wrote outside ${table}`).toEqual([]);
    };
    if (reported) {
      await only("reports", async () => {
        tried("POST", "/v1/reports");
        const reply = await send("POST", "/v1/reports", me, { targetAccountId: other.accountId, context: "chat",
          category: "spam_or_scam", messageId: reported.id });
        expect(reply.statusCode, `${say()} reporting a message by the line`).toBe(m.pairs.get(f)!.ended! >= m.line ? 204 : 404);
      });
    }
    tried("DELETE", `/v1/friendships/${f}`);
    tried("POST", "/v1/blocks");
    // Only the first of the two meets a row that is not marked yet, so they take turns there. What is noted is what ran.
    const stillUnmarked = before.get("friendships")!.get(f)?.removed_at === null;
    let noted = !stillUnmarked;
    const ran = (act: "block" | "removal") => {
      if (!noted) sent.add(`unmarked: ${act} first`);
      noted = true;
    };
    const acts = [
      () => only("blocks", () => { ran("block"); return send("POST", "/v1/blocks", me, { accountId: other.accountId }); }),
      () => only("friendships", async () => {
        ran("removal");
        expect((await send("DELETE", `/v1/friendships/${f}`, me)).statusCode, say()).toBe(204);
      }),
    ];
    if (!stillUnmarked || unmarked++ % 2) acts.reverse();
    for (const act of acts) await act();
  }
  // `first` is what stopped the run, if anything did: a clean-up that fails too must not take its place.
  const close = async (first?: unknown) => {
    let later: unknown;
    try {
      try { await app.close(); await eyes.end(); } finally { await suite.close(); vi.restoreAllMocks(); }
    } catch (error) {
      later = error;
    }
    if (later === undefined) return;
    if (first === undefined) throw later;
    throw new AggregateError([first, later], `the clean-up failed too, after: ${String(first)}`, { cause: first });
  };
  return { suite, app, eyes, db, m, say, note, everyone, name, send, quiet, round, clock, advance, runOut, count, words,
    heard, newLoop: () => { loop = freshLoop(); }, request, message, consent, friends, v3, block, remove, suspended,
    lifted, call, settle, profile, code, probe, sent, onlyTheLine, staff, writes, close };
}

// T-052 S6a, fresh Opus (O), round 1: a real history over the real routes, then every step, then the id looked for everywhere;
// what the person who stays gets from every route before and after; the states of two accounts; lift and codes afterwards.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { HTTPMethods } from "fastify";
import { buildApp, startServer } from "@src/app.ts";
import { cleanExpiredErasureHashes } from "@src/auth/small-clean.ts";
import { enforceEraBarrier } from "@src/consent/era.ts";
import { runNoticeJob, findNoticePairs } from "@src/consent/notice.ts";
import { Delivery } from "@src/delivery.ts";
import { RateLimiter } from "@src/limits.ts";
import { eraseCallStep } from "@src/safety/erase/call-step.ts";
import { eraseChatStep } from "@src/safety/erase/chat-step.ts";
import { eraseConsentStep } from "@src/safety/erase/consent-step.ts";
import { eraseBarePairStep, finishAccountStep } from "@src/safety/erase/last-step.ts";
import { eraseProfileStep } from "@src/safety/erase/profile-step.ts";
import { makeInvitation } from "@src/staff/codes.ts";
import { ban, lift, suspend } from "@src/staff/decide.ts";
import { readReport } from "@src/staff/report.ts";
import { callPeople, type Person } from "@src/test-call-ends.ts";
import { isolatedDatabase } from "@src/test-db.ts";
import { roomStub } from "@src/test-room-media.ts";

const say = (text: string) => process.stdout.write(`${text}\n`);

describe("S6a: the whole way", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let port: number;
  const stub = roomStub();
  const sockets: WebSocket[] = [];
  const sql = async <T = Record<string, unknown>>(text: string, values: unknown[] = []) =>
    (await suite.pool.query(text, values)).rows as T[];
  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    app = buildApp({ ...suite, media: stub.media, push: { standard: async () => undefined, voip: async () => undefined },
      config: { ...suite.config, FRIEND_CALLS_ENABLED: true, CONSENT_V3_ENABLED: true } });
    port = await startServer(app, 0);
    people = callPeople(app, suite.pool);
    await sql("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours'");
    await sql("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  }, 60_000);
  afterAll(async () => {
    for (const socket of sockets) socket.close();
    for (const client of app?.websocketServer.clients ?? []) client.terminate();
    await app?.close(); await suite?.close(); vi.restoreAllMocks();
  }, 60_000);

  const services = () => ({ pool: suite.pool, delivery: new Delivery(undefined) });
  const age = async ({ accountId }: Person) => {
    await sql("UPDATE accounts SET closed_at = closed_at - interval '700 hours' WHERE id = $1", [accountId]);
    await sql(`UPDATE account_erasures SET asked_at = asked_at - interval '700 hours', due_at = due_at - interval '700 hours',
      sign_in_kept_until = sign_in_kept_until - interval '700 hours' WHERE account_id = $1`, [accountId]);
  };
  const remove = async (who: Person) => { expect((await people.send("DELETE", "/v1/account", who)).statusCode).toBe(200); await age(who); };
  const era = async () => Number((await sql<{ era: string }>("SELECT era FROM consent_era"))[0]!.era);
  const steps = async (id: string) => {
    while ((await eraseChatStep(suite.pool, id)).status === "deleted_batch");
    while ((await eraseConsentStep(suite.pool, id, await era())).status === "deleted_batch");
    while ((await eraseCallStep(suite.pool, id)).status === "deleted_batch");
  };
  const requestsGone = (who: Person) => sql("DELETE FROM friend_requests WHERE $1 IN (sender, recipient)", [who.accountId]);
  async function holding(text: string) {
    const found: string[] = [];
    for (const { t, c } of await sql<{ t: string; c: string }>(`SELECT table_name AS t, column_name AS c FROM information_schema.columns
      WHERE table_schema = current_schema() ORDER BY 1, 2`)) {
      if ((await sql(`SELECT 1 FROM ${t} x WHERE strpos(x.${c}::text, $1) > 0 LIMIT 1`, [text])).length) found.push(`${t}.${c}`);
    }
    return found;
  }
  const v3 = (who: Person, id: string, enabled: boolean, writer: string, writeSeq: number) => app.inject({ method: "PUT",
    url: `/v3/friendships/${id}/call-consent`, headers: { authorization: `Bearer ${who.sessionToken}` },
    payload: { friendshipId: id, enabled, writer, op: randomUUID(), writeSeq, base: 0, era: 1 } });

  // Friends with everything: chat, v1, v2 and v3 consent with its confirm, a declined call and one with both tokens, ended.
  async function rich(d: Person, l: Person) {
    const id = await people.enabled(d, l);
    const offer = (await people.send("GET", `/v2/friendships/${id}/call-consent`, l)).json<{ receipt: string }>();
    expect((await people.send("POST", `/v2/friendships/${id}/call-consent/confirm`, l, { receipt: offer.receipt })).statusCode).toBe(200);
    for (const who of [d, l]) {
      const writer = randomUUID();
      expect((await v3(who, id, false, writer, 1)).statusCode).toBe(200);
      const on = await v3(who, id, true, writer, 2);
      expect(on.statusCode).toBe(200);
      expect((await people.send("POST", `/v3/friendships/${id}/call-consent/confirm`, who, { receipt: on.json<{ offer: { receipt: string } }>().offer.receipt })).statusCode).toBe(200);
    }
    const ring = async () => {
      const made = await people.send("POST", "/v1/calls", d, { friendshipId: id });
      expect(made.statusCode).toBe(201);
      return made.json<{ id: string }>().id;
    };
    const declined = await ring();
    expect((await people.action(l, declined, "decline")).statusCode).toBe(200);
    const spoken = await ring();
    expect((await people.action(l, spoken, "accept")).statusCode).toBe(200);
    for (const who of [d, l]) expect((await people.send("POST", `/v1/calls/${spoken}/token`, who)).statusCode).toBe(200);
    expect((await people.action(l, spoken, "end")).statusCode).toBe(200);
    const [message] = await sql<{ id: string }>("SELECT id FROM messages WHERE friendship_id = $1 AND sender = $2", [id, d.accountId]);
    return { id, declined, spoken, message: message!.id };
  }
  const cleanRooms = () => sql("DELETE FROM room_cleanup"); // the clean-up loop is not started here: its end is what counts

  // Every route of the person who stays that takes the friendship, its calls, its messages or the other account.
  async function asked(l: Person, d: Person, had: Awaited<ReturnType<typeof rich>>) {
    const writer = randomUUID(), { id, spoken, message } = had;
    const all: Array<[HTTPMethods, string, object?, Record<string, string>?]> = [
      ["GET", "/v1/friendships"], ["GET", "/v1/friend-requests"], ["GET", "/v1/discovery"], ["GET", `/v1/profiles/${d.accountId}`],
      ["GET", `/v1/friendships/${id}/messages`], ["POST", `/v1/friendships/${id}/messages`, { friendshipId: id, text: "x" }],
      ["GET", `/v1/friendships/${id}/call-consent`], ["PUT", `/v1/friendships/${id}/call-consent`, { friendshipId: id, enabled: true }],
      ["GET", `/v2/friendships/${id}/call-consent`], ["PUT", `/v2/friendships/${id}/call-consent`, { friendshipId: id, enabled: false }],
      ["GET", `/v3/friendships/${id}/call-consent`, undefined, { "consent-writer": writer }],
      ["PUT", `/v3/friendships/${id}/call-consent`, { friendshipId: id, enabled: true, writer, op: randomUUID(), writeSeq: 1, base: 0, era: 1 }],
      ["PUT", `/v3/friendships/${id}/call-consent`, { friendshipId: id, enabled: false, writer, op: randomUUID(), writeSeq: 2, base: 0, era: 1 }],
      ["POST", "/v1/calls", { friendshipId: id }], ["GET", `/v1/calls/${spoken}`], ["POST", `/v1/calls/${spoken}/token`],
      ["POST", `/v1/calls/${spoken}/actions`, { callId: spoken, action: "end" }],
      ["POST", "/v1/friend-requests", { to: d.accountId, introPromptId: "new_here" }],
      ["POST", "/v1/talk-requests", { kind: "practice", language: "en", promptId: "practice_short", to: d.accountId, idempotencyKey: randomUUID() }],
      ["POST", "/v1/reports", { targetAccountId: d.accountId, category: "other", context: "chat", messageId: message }],
      ["POST", "/v1/reports", { targetAccountId: d.accountId, category: "other", context: "call", callId: spoken }],
      ["POST", "/v1/reports", { targetAccountId: d.accountId, category: "other", context: "profile" }],
      ["POST", "/v1/blocks", { accountId: d.accountId }], ["POST", "/v1/blocks", { accountId: d.accountId }],
    ];
    const got: string[] = [];
    for (const [method, url, payload, headers] of all) {
      const reply = await app.inject({ method, url, ...(payload && { payload }), headers: { authorization: `Bearer ${l.sessionToken}`, ...headers } });
      got.push(`${method} ${url.replace(id, "<f>").replace(spoken, "<c>").replace(d.accountId, "<d>")} ${JSON.stringify(payload ?? {}).includes("\"enabled\":false") ? "off " : ""}`
        + `${JSON.stringify(payload ?? {}).match(/"context":"\w+"/)?.[0] ?? ""} -> ${reply.statusCode} ${reply.body.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "<t>").slice(0, 160)}`);
    }
    return got;
  }

  it("leaves nothing but the shell, the receipt, blocks, reports and the staff log, and what hung on the pair is gone too", async () => {
    const [d, l, m, n, x, y] = [await people.person(), await people.person(), await people.person(), await people.person(),
      await people.person(), await people.person()];
    const had = await rich(d, l);
    const other = await rich(l, m); // L's own other friendship: must not change
    await people.askFriend(d, m); await people.askFriend(n, d);
    await people.block(d, x); await people.block(y, d);
    for (const [by, of] of [[l, d], [d, l]] as const) {
      for (const extra of [{ context: "chat", messageId: had.message }, { context: "call", callId: had.spoken }]) {
        const reply = await people.send("POST", "/v1/reports", by, { targetAccountId: of.accountId, category: "other", ...extra });
        say(`report ${extra.context}: ${reply.statusCode}`);
      }
    }
    const { rows: lateral } = await suite.pool.query("SELECT t.* FROM (SELECT count(*) n FROM consent_ops) t");
    say(`consent_ops before: ${JSON.stringify(lateral)}`);
    say(`before, account: ${(await holding(d.accountId)).join(", ")}`);
    say(`before, friendship: ${(await holding(had.id)).join(", ")}`);
    const bystander = async () => JSON.stringify(await Promise.all(["friendships", "messages", "consents", "consent_owners", "consent_writers",
      "consent_ops", "pair_notice", "calls"].map((t) => sql(`SELECT t::text AS r FROM ${t} t WHERE strpos(t::text, $1) > 0 ORDER BY 1`, [other.id]))));
    const before = await bystander();
    await remove(d);
    await cleanRooms();
    expect(await eraseProfileStep(suite.pool, d.accountId)).toBe(true);
    await steps(had.id);
    expect(await finishAccountStep(suite.pool, d.accountId)).toBe("waits");
    expect(await eraseBarePairStep(suite.pool, had.id)).toBe("deleted");
    await requestsGone(d); await cleanExpiredErasureHashes(suite.pool);
    expect(await finishAccountStep(suite.pool, d.accountId)).toBe("erased");
    say(`after, account: ${(await holding(d.accountId)).join(", ")}`);
    say(`after, friendship: ${(await holding(had.id)).join(", ")}`);
    say(`after, message: ${(await holding(had.message)).join(", ")}`);
    say(`after, call: ${(await holding(had.spoken)).join(", ")}`);
    expect(await holding(had.id)).toEqual([]);
    expect(await bystander()).toBe(before);
  });

  it("the person who stays hears the same from every route with the row there and with it gone", async () => {
    const way = async (gone: boolean) => {
      const [d, l] = [await people.person(), await people.person()];
      await sql("UPDATE accounts SET languages = '{en}', profile_set = true, email_confirmed_at = now() WHERE id = $1", [l.accountId]);
      const had = await rich(d, l);
      await remove(d); await cleanRooms();
      expect(await eraseProfileStep(suite.pool, d.accountId)).toBe(true);
      await steps(had.id);
      if (gone) expect(await eraseBarePairStep(suite.pool, had.id)).toBe("deleted");
      const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v3", l.sessionToken]);
      const frames: string[] = [];
      sockets.push(socket);
      socket.addEventListener("message", (event) => frames.push(String(event.data).replaceAll(d.accountId, "<d>").replaceAll(had.id, "<f>").slice(0, 200)));
      await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
      await runNoticeJob({ ...services(), config: suite.config } as never, had.id);
      const got = await asked(l, d, had);
      await new Promise((resolve) => setTimeout(resolve, 300));
      return { got: got.map((line) => line.replaceAll(d.accountId, "<d>").replaceAll(l.accountId, "<l>").replaceAll(had.id, "<f>")
        .replace(/freq_[\w-]+/g, "<r>").replace(/end_\d+/g, "<h>")), frames: frames.length };
    };
    const there = await way(false), gone = await way(true);
    for (const line of there.got) say(`  ${line}`);
    say(`frames there ${there.frames}, gone ${gone.frames}`);
    // The list of discovery holds whoever is there.
    const bare = (lines: string[]) => lines.filter((line) => !line.startsWith("GET /v1/discovery"));
    expect(bare(gone.got)).toEqual(bare(there.got));
    expect(gone.frames).toBe(there.frames);
  });

  type State = "active" | "closed" | "suspended" | "banned" | "asked while suspended" | "asked while banned" | "erased";
  const into = async (who: Person, state: State) => {
    if (state === "closed") { expect((await (await people.closing(who))()).statusCode).toBe(201); await age(who); }
    if (state.includes("suspended")) expect((await suspend(services(), "s1", who.accountId, { reason: "rules", until: "until_lifted" })).answer).toBe("done");
    if (state.includes("banned")) expect((await ban(services(), "s1", who.accountId, { reason: "rules" })).answer).toBe("done");
    if (state.startsWith("asked") || state === "erased") await remove(who);
    if (state === "erased") expect(await eraseProfileStep(suite.pool, who.accountId)).toBe(true);
  };
  const STATES: State[] = ["active", "closed", "suspended", "banned", "asked while suspended", "asked while banned", "erased"];
  it("S6a1: takes the row in exactly the states where one of its own two profiles is erased", async () => {
    const wrong: string[] = [];
    let seen = 0;
    for (const first of STATES) for (const second of STATES) for (const ended of ["no", "a blocks b", "b blocks a"]) {
      if (STATES.indexOf(first) > STATES.indexOf(second)) continue;
      const [a, b] = [await people.person(), await people.person()];
      const id = await people.enabled(a, b);
      if (ended !== "no") expect((await (ended === "a blocks b" ? people.block(a, b) : people.block(b, a))).statusCode).toBe(204);
      if (ended !== "no") await sql("UPDATE friendships SET removed_at = removed_at - interval '49 hours' WHERE id = $1", [id]);
      await into(a, first); await into(b, second);
      await steps(id);
      const got = await eraseBarePairStep(suite.pool, id);
      const want = first === "erased" || second === "erased" ? "deleted" : "waits";
      seen++;
      if (got !== want) wrong.push(`${first} / ${second} / ${ended}: ${got}`);
      const there = (await sql("SELECT 1 FROM friendships WHERE id = $1", [id])).length;
      if (there !== Number(want === "waits")) wrong.push(`${first} / ${second} / ${ended}: row ${there}`);
    }
    say(`states seen: ${seen}`);
    expect(wrong).toEqual([]);
  });

  it("a stamped account that was deleted while barred can be lifted, and no act of staff brings anything back", async () => {
    for (const state of ["asked while suspended", "asked while banned"] as const) {
      const [d, l] = [await people.person(), await people.person()];
      const id = await people.enabled(d, l);
      await into(d, state);
      expect(await eraseProfileStep(suite.pool, d.accountId)).toBe(true);
      await steps(id); expect(await eraseBarePairStep(suite.pool, id)).toBe("deleted");
      await requestsGone(d); await cleanExpiredErasureHashes(suite.pool);
      expect(await finishAccountStep(suite.pool, d.accountId)).toBe("erased");
      const row = () => sql("SELECT status, erased_at, bio, handle, closed_at IS NULL AS open FROM accounts WHERE id = $1", [d.accountId]);
      const [was] = await row();
      expect((await lift(services(), "s1", d.accountId)).answer).toBe("done");
      const [is] = await row();
      say(`${state}: ${was!.status} -> ${is!.status}`);
      expect(is!.erased_at).toEqual(was!.erased_at);
      expect(await finishAccountStep(suite.pool, d.accountId)).toBe("already_done");
      expect(await holding(d.accountId)).toEqual(["account_erasures.account_id", "accounts.id", "staff_log.account_id"]);
    }
  });

  it("the person comes back with a code after the stamp: friends again, blocks and staff questions as they should be", async () => {
    const [d, l, k] = [await people.person(), await people.person(), await people.person()];
    const id = await people.enabled(d, l);
    await people.block(k, d);
    await remove(d); expect(await eraseProfileStep(suite.pool, d.accountId)).toBe(true);
    await steps(id); expect(await eraseBarePairStep(suite.pool, id)).toBe("deleted");
    await requestsGone(d); await cleanExpiredErasureHashes(suite.pool);
    expect(await finishAccountStep(suite.pool, d.accountId)).toBe("erased");
    const made = await makeInvitation(services(), "s1", { days: 3, after: d.accountId });
    expect(made.answer).toBe("done");
    const handle = (await sql<{ handle: string }>("SELECT handle FROM accounts WHERE id = $1", [d.accountId]))[0]!.handle;
    // Codes are asked for only where the server says so: a second app on the same database, for this one registration.
    const door = buildApp({ ...suite, media: stub.media, config: { ...suite.config, INVITATION_REQUIRED: true } });
    const back = await door.inject({ method: "POST", url: "/v1/accounts", headers: { "yaarian-invitation": (made as { code: string }).code, "invitation-code": (made as { code: string }).code },
      payload: { installId: randomUUID(), handle, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
    say(`back: ${back.statusCode} ${back.body.slice(0, 60)}`);
    await door.close();
    const [old] = await sql("SELECT status, handle, erased_at IS NOT NULL AS stamped, line_id IS NOT NULL AS line FROM accounts WHERE id = $1", [d.accountId]);
    say(`old account: ${JSON.stringify(old)}; ids: ${(await holding(d.accountId)).join(", ")}`);
    expect(await finishAccountStep(suite.pool, d.accountId)).toBe("already_done");
    if (back.statusCode !== 201) return;
    const again = back.json<Person>();
    say(`linked: ${JSON.stringify(await sql(`SELECT (SELECT line_id FROM accounts WHERE id = $1) IS NOT DISTINCT FROM (SELECT line_id FROM accounts WHERE id = $2) AS line,
      EXISTS (SELECT 1 FROM blocks WHERE blocker = $3 AND target = $2) AS blocked`, [d.accountId, again.accountId, k.accountId]))}`);
    const id2 = await people.enabled(again, l);
    expect((await people.send("POST", "/v1/reports", k, { targetAccountId: again.accountId, category: "other", context: "profile" })).statusCode).toBeLessThan(500);
    const [report] = await sql<{ id: string }>("SELECT id FROM reports WHERE target = $1", [again.accountId]);
    if (report) say(`staff friend L asked about the new account: ${JSON.stringify(await readReport(suite.pool, { staff: "s1", account: l.accountId }, report.id))}`);
    expect((await people.send("GET", "/v1/friendships", l)).body).toContain(id2);
    expect(await eraseBarePairStep(suite.pool, id2)).toBe("waits");
  });

  it("a raise of the consent era and the notice sweep beside a bare row do nothing to it, and do not deadlock", async () => {
    const made: string[] = [];
    for (let i = 0; i < 6; i++) {
      const [d, l] = [await people.person(), await people.person()];
      const id = await people.enabled(d, l);
      await remove(d); expect(await eraseProfileStep(suite.pool, d.accountId)).toBe(true); await steps(id); made.push(id);
    }
    const [first, ...rest] = await Promise.all([enforceEraBarrier(suite.pool, 2), ...made.map((id) => eraseBarePairStep(suite.pool, id).catch((e: Error) => e.message))]);
    say(`era ${JSON.stringify(first)}; ${rest.join(", ")}`);
    for (const id of made) expect(["deleted", "nothing_left"]).toContain(await eraseBarePairStep(suite.pool, id));
    expect((await findNoticePairs(suite.pool)).filter((id) => made.includes(id))).toEqual([]);
  });
});

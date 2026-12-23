// Opus r1 reproduction (F-T-041-701, 702): what a refused person of a practice call can see: status, body, headers, the
// statements that ran and whether the request waited for the call row. Hang-up against block, both through the real routes.
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";

import { newOpaqueId, RegisterResponse } from "@yaarian/shared";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { acceptDigest } from "./calls/accept-session.js";
import { isolatedDatabase } from "./test-db.js";
import { seedPracticeCall } from "./test-practice-call.js";
import { roomStub } from "./test-room-media.js";

type Person = RegisterResponse;
interface Practice { callId: string; caller: Person; callee: Person }

const APP = `zz_${randomUUID().slice(0, 8)}`;
const prototype = pg.Client.prototype as unknown as { query: (...args: unknown[]) => unknown };
const original = prototype.query;
let log: string[] | undefined;

describe("what a refused person can see", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let pool: pg.Pool;
  const stub = roomStub();
  const lines: string[] = [];
  const table: unknown[] = [];
  let handles = 0;
  const sql = (text: string, args: unknown[] = []) => suite.pool.query(text, args);

  beforeAll(async () => {
    suite = await isolatedDatabase();
    pool = new pg.Pool({ connectionString: suite.config.DATABASE_URL, application_name: APP });
    const push = { standard: async () => undefined, voip: async () => undefined };
    app = buildApp({ config: suite.config, pool, redisPrefix: suite.redisPrefix, media: stub.media, push, log: (line) => lines.push(line) });
    await app.ready();
    await sql("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    prototype.query = function (this: { connectionParameters?: { application_name?: string } }, ...args: unknown[]) {
      if (log && this.connectionParameters?.application_name === APP) {
        const first = args[0] as string | { text: string };
        log.push((typeof first === "string" ? first : first.text).replace(/\s+/g, " ").trim().slice(0, 90));
      }
      return original.apply(this, args);
    };
  }, 30_000);
  afterAll(async () => {
    prototype.query = original;
    writeFileSync(new URL("../zz-refusal-path.json", import.meta.url), `${JSON.stringify(table, null, 1)}\n`);
    await app?.close();
    await pool?.end();
    await suite?.close();
  }, 30_000);

  async function register(): Promise<Person> {
    handles += 1;
    const handle = `zz${String.fromCharCode(...[...String(handles)].map((digit) => 97 + Number(digit)))}`;
    const response = await app.inject({ method: "POST", url: "/v1/accounts", payload: { installId: randomUUID(), handle,
      clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true }, remoteAddress: `10.0.0.${handles}` });
    return RegisterResponse.parse(response.json());
  }
  async function practice(): Promise<Practice> {
    const [caller, callee] = [await register(), await register()];
    await sql("UPDATE accounts SET email_confirmed_at = clock_timestamp()");
    const nonce = newOpaqueId("room");
    const sid = `RM_${randomUUID()}`;
    const { callId } = await seedPracticeCall(suite.pool, caller.accountId, callee.accountId,
      { roomNonce: nonce, roomSid: sid, roomReadyAt: new Date() });
    const hash = ((await sql("SELECT token_hash FROM sessions WHERE account_id = $1", [callee.accountId])).rows[0] as { token_hash: string }).token_hash;
    await sql("UPDATE calls SET room_provisioned_once = true, accept_session_digest = $2 WHERE id = $1", [callId, acceptDigest(callId, hash)]);
    stub.rooms.set(callId, { nonce, sid });
    return { callId, caller, callee };
  }
  const send = (who: Person, method: "GET" | "POST", url: string, payload?: object) => app.inject({ method, url,
    ...(payload ? { payload } : {}), headers: { authorization: `Bearer ${who.sessionToken}` } });

  async function ask(name: string, call: Practice, who: Person) {
    const from = lines.length;
    log = [];
    const reply = await send(who, "POST", `/v1/calls/${call.callId}/token`);
    const statements = log;
    log = undefined;
    await expect.poll(() => lines.slice(from).some((line) => line.includes("/token"))).toBe(true);
    const code = (JSON.parse(lines.slice(from).find((line) => line.includes("/token"))!) as { error?: string }).error;
    const headers = Object.fromEntries(Object.entries(reply.headers).filter(([key]) => key !== "date"));
    const seen = { status: reply.statusCode, body: reply.body, headers };
    table.push({ name, code, ...seen, statements });
    return { seen, code, statements };
  }
  const hangUp = async (call: Practice) => {
    const reply = await send(call.callee, "POST", `/v1/calls/${call.callId}/actions`, { callId: call.callId, action: "end" });
    expect(reply.statusCode).toBeLessThan(504);
  };
  const block = async (call: Practice) => {
    const reply = await send(call.callee, "POST", "/v1/blocks", { accountId: call.caller.accountId });
    expect(reply.statusCode).toBeLessThan(504);
  };
  const settled = async (call: Practice) => {
    await expect.poll(async () => (await sql("SELECT 1 FROM room_cleanup WHERE call_id = $1", [call.callId])).rowCount).toBe(0);
    expect((await sql("SELECT state FROM calls WHERE id = $1", [call.callId])).rows).toEqual([{ state: "ended" }]);
  };

  it("control: a running call gives both a token", async () => {
    const call = await practice();
    expect((await ask("ok caller", call, call.caller)).seen.status).toBe(200);
    expect((await ask("ok callee", call, call.callee)).seen.status).toBe(200);
  });

  it("701a: after the callee hangs up or blocks, the caller's refused token request runs the same statements", async () => {
    const [ended, blocked] = [await practice(), await practice()];
    await hangUp(ended);
    await block(blocked);
    for (const call of [ended, blocked]) await settled(call);
    const [a, b] = [await ask("caller after a hang-up", ended, ended.caller), await ask("caller after a block", blocked, blocked.caller)];
    expect(b.seen).toEqual(a.seen); // status, body, headers
    expect(b.statements).toEqual(a.statements);
  });

  it("701b: while the call row is held (as the room clean-up holds it), hang-up and block both wait or both answer", async () => {
    const waited: Record<string, boolean> = {};
    for (const [name, act] of [["hang-up", hangUp], ["block", block]] as const) {
      const call = await practice();
      await act(call);
      await settled(call);
      const holder = await suite.pool.connect();
      try {
        await holder.query("BEGIN");
        await holder.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [call.callId]);
        let done = false;
        const pending = send(call.caller, "POST", `/v1/calls/${call.callId}/token`).then((reply) => { done = true; return reply; });
        await new Promise((resolve) => setTimeout(resolve, 700));
        waited[name] = !done;
        await holder.query("ROLLBACK");
        expect((await pending).statusCode).toBe(403);
      } finally {
        holder.release();
      }
    }
    table.push({ name: "waits for the held call row", waited });
    expect(waited.block).toBe(waited["hang-up"]);
  });

  it("701c: the other person's hidden state on an ended call does not change the statements", async () => {
    const paths: Record<string, number> = {};
    const states: Array<[string, (call: Practice) => Promise<unknown>]> = [
      ["nothing", async () => undefined],
      ["restricted", (call) => sql("INSERT INTO call_kind_restrictions VALUES ($1, 'practice', NULL)", [call.callee.accountId])],
      ["suspended", (call) => sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [call.callee.accountId])],
      ["email", (call) => sql("UPDATE accounts SET email_confirmed_at = NULL WHERE id = $1", [call.callee.accountId])],
    ];
    for (const [name, change] of states) {
      const call = await practice();
      await hangUp(call);
      await settled(call);
      await change(call);
      paths[name] = (await ask(`ended, callee: ${name}`, call, call.caller)).statements.length;
    }
    expect(new Set(Object.values(paths)).size, JSON.stringify(paths)).toBe(1);
  });

  it("702: after a hang-up the log does not call the accepting session another session", async () => {
    const call = await practice();
    await hangUp(call);
    await settled(call);
    expect((await ask("callee (accepting session) after a hang-up", call, call.callee)).code).toBe("not_accepted");
  });

  it("table: a running call, each reason", async () => {
    const changes: Array<[string, (call: Practice) => Promise<unknown>]> = [
      ["blocked row only", (call) => sql("INSERT INTO blocks (blocker, target) VALUES ($1, $2)", [call.callee.accountId, call.caller.accountId])],
      ["restricted", (call) => sql("INSERT INTO call_kind_restrictions VALUES ($1, 'practice', NULL)", [call.callee.accountId])],
      ["suspended", (call) => sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [call.callee.accountId])],
      ["email", (call) => sql("UPDATE accounts SET email_confirmed_at = NULL WHERE id = $1", [call.callee.accountId])],
      ["past the planned end", (call) => sql(`UPDATE calls SET created_at = clock_timestamp() - interval '40 minutes',
        accepted_at = clock_timestamp() - interval '40 minutes', planned_end_at = clock_timestamp() - interval '1 minute' WHERE id = $1`, [call.callId])],
    ];
    for (const [name, change] of changes) {
      const call = await practice();
      await change(call);
      const result = await ask(`running: ${name}`, call, call.caller);
      expect(result.seen.status, name).toBe(403);
      expect(result.seen.body, name).toBe('{"error":"not_accepted"}');
    }
  });
});

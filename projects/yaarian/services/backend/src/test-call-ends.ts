// T-041 S5a: people and calls for the ending tests. Friend calls go through the real routes; a practice call is seeded.
import { createHash, randomUUID } from "node:crypto";

import { CLOSE_ACCOUNT_HEADER, EXISTING_ACCOUNT_HEADER, FriendRequest, RegisterResponse } from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import type { Pool } from "pg";

import type { buildApp } from "./app.js";
import { REGISTRATION_BUDGET_MS } from "./auth/replace.js";
import { seedPracticeCall } from "./test-practice-call.js";

export type Person = RegisterResponse;
export interface TestCall { id: string; caller: Person; callee: Person; friendshipId?: string; requestId?: string }
let counter = 0;

// A closing waits for the key (0, 0), which belongs to the database and so to every suite of the test database: it can
// answer 503 for what another test file holds (F-T-041-1422). A test then asks again, as a person would who taps again:
// the app does not ask by itself. Only after a 503 that took that wait, which uses up a registration's whole budget: the
// 5 s less 1 s of slack, so more than 4 s. A quicker 503 has another reason and stays a failure (F-T-041-1541).
const KEY_WAIT_MS = REGISTRATION_BUDGET_MS - 1_000;
// How long the one request took that gave a reply, for an `ask` that makes more than one (F-T-041-1522).
const took = new WeakMap<object, number>();
export async function timed<T extends object>(request: () => PromiseLike<T>): Promise<T> {
  const started = performance.now();
  const reply = await request();
  took.set(reply, performance.now() - started);
  return reply;
}
export async function againOn503<T extends { statusCode: number }>(ask: () => PromiseLike<T>): Promise<T> {
  for (let asked = 1; ; asked++) {
    const started = performance.now();
    const reply = await ask();
    const waited = took.get(reply) ?? performance.now() - started;
    if (reply.statusCode !== 503 || waited <= KEY_WAIT_MS || asked > 3) return reply;
  }
}

export function callPeople(app: ReturnType<typeof buildApp>, pool: Pool) {
  const send = (method: HTTPMethods, url: string, by?: Person, payload?: object) => app.inject({ method, url,
    ...(payload ? { payload } : {}), ...(by ? { headers: { authorization: `Bearer ${by.sessionToken}` } } : {}) });
  const person = async () => RegisterResponse.parse((await send("POST", "/v1/accounts", undefined, { installId: randomUUID(),
    handle: `end_${++counter}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true })).json());
  const two = async () => [await person(), await person()] as const;
  const askFriend = async (by: Person, other: Person) => FriendRequest.parse(
    (await send("POST", "/v1/friend-requests", by, { to: other.accountId, introPromptId: "new_here" })).json());
  const action = (by: Person, callId: string, name: string) =>
    send("POST", `/v1/calls/${callId}/actions`, by, { callId, action: name });
  const block = (by: Person, other: Person) => send("POST", "/v1/blocks", by, { accountId: other.accountId });

  // Friends, warmed up, both consents on.
  const enabled = async (caller: Person, callee: Person): Promise<string> => {
    const request = await askFriend(caller, callee);
    await send("POST", `/v1/friend-requests/${request.id}/actions`, callee, { requestId: request.id, action: "accept" });
    const { rows } = await pool.query<{ id: string }>(`UPDATE friendships SET since = clock_timestamp() - interval '25 hours'
      WHERE account_a = $1 AND account_b = $2 RETURNING id`, [caller.accountId, callee.accountId].sort());
    const friendshipId = rows[0]!.id;
    for (const one of [caller, callee]) {
      await send("POST", `/v1/friendships/${friendshipId}/messages`, one, { friendshipId, text: "hello" });
    }
    for (const one of [caller, callee]) {
      await send("PUT", `/v1/friendships/${friendshipId}/call-consent`, one, { friendshipId, enabled: true });
    }
    return friendshipId;
  };
  // A ring, which the callee may accept.
  // `before` runs when the two are ready and nothing rings yet: a test that wants to hear the ring listens here.
  const friendCall = async (state: "ringing" | "accepted",
    before: (caller: Person, callee: Person) => Promise<unknown> = async () => undefined): Promise<TestCall> => {
    const [caller, callee] = await two();
    const friendshipId = await enabled(caller, callee);
    await before(caller, callee);
    const { id } = (await send("POST", "/v1/calls", caller, { friendshipId })).json<{ id: string }>();
    if (state === "accepted" && (await action(callee, id, "accept")).statusCode !== 200) throw new Error("accept failed");
    return { id, caller, callee, friendshipId };
  };
  const practiceCall = async (options: Parameters<typeof seedPracticeCall>[3] = {}): Promise<TestCall> => {
    const [caller, callee] = await two();
    const { callId, requestId } = await seedPracticeCall(pool, caller.accountId, callee.accountId,
      { roomReadyAt: new Date(), roomNonce: `room_${randomUUID()}`, roomSid: `RM_${randomUUID()}`, ...options });
    return { id: callId, caller, callee, requestId };
  };
  // A ring's two times move back together, so that it has run out.
  const ringOut = (db: Pick<Pool, "query">, id: string) => db.query(`UPDATE calls SET created_at = created_at - interval '2 minutes',
    ring_expires_at = ring_expires_at - interval '2 minutes' WHERE id = $1`, [id]);
  // Runs `request` while another connection holds what `hold` took, waits until the request waits on it, then commits.
  const whileHeld = async <T>(hold: (db: Pick<Pool, "query">) => Promise<unknown>, request: () => PromiseLike<T>,
    before: () => Promise<unknown> = async () => undefined): Promise<T> => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await hold(client);
      const { pid } = (await client.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!;
      const running = Promise.resolve(request());
      const waits = async () => (await pool.query("SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))", [pid])).rowCount;
      for (let tries = 0; !await waits(); tries++) {
        if (tries > 300) throw new Error("the request never waited");
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      await before();
      await client.query("COMMIT");
      return await running;
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  };
  // The closing of an account (T-048): its phone registers again and, if the account was used, names it. Returns the act,
  // to be run when the test wants it.
  const closing = async (who: Person, handle = `end_${++counter}`) => {
    const installId = randomUUID();
    await pool.query("UPDATE accounts SET install_hash = $2 WHERE id = $1",
      [who.accountId, createHash("sha256").update(installId).digest("hex")]);
    const payload = { installId, handle, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true };
    return async () => {
      const first = await timed(() => send("POST", "/v1/accounts", undefined, payload));
      const value = first.headers[EXISTING_ACCOUNT_HEADER.toLowerCase()];
      return value === undefined ? first : timed(() => app.inject({ method: "POST", url: "/v1/accounts", payload,
        headers: { [CLOSE_ACCOUNT_HEADER]: String(value) } }));
    };
  };
  return { send, person, askFriend, action, block, enabled, friendCall, practiceCall, ringOut, whileHeld, closing };
}

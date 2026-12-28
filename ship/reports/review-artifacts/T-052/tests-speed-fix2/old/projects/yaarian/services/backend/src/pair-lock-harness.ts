// T-029 S0a: test-only harness that parks one real HTTP request on a real database lock and reports whether
// another request's transaction ends while the first is still blocked (docs/lock-coupling-design.md, section 4).
// It uses no production seam: each role is its own app and pool, and its connections carry the role as the
// PostgreSQL application_name, so pg_blocking_pids can say which role a request waited on.
import { randomUUID } from "node:crypto";

import { FriendRequest, RegisterResponse } from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { Pool, type PoolClient } from "pg";

import { buildApp } from "./app.js";
import { nap, plant } from "./plant.js";
let looksLeft = 1;
let parksLeft = 1;
import type { Media } from "./rooms/media.js";
import type { isolatedDatabase } from "./test-db.js";

export type Suite = Awaited<ReturnType<typeof isolatedDatabase>>;
export type User = RegisterResponse;
// Red-to-green tests for the S0 fence run by default since S0b; YAARIAN_T029_S0_FENCE=0 skips them (to see them fail on S0a).
export const FENCE_LANDED = process.env.YAARIAN_T029_S0_FENCE !== "0";
// Handles are unique per suite, so the counter outlives each scenario.
let handleCounter = 0;
export const POLL_MS = 15;
export const TIMEOUT_MS = 5_000;
// Statements of a parked request run only after its own account locks, so a table lock parks it on every head.
export type ParkTable = "blocks" | "friend_requests" | "friendships" | "messages" | "calls" | "consents";
export const tableLock = (table: ParkTable) => `LOCK TABLE ${table} IN SHARE ROW EXCLUSIVE MODE`;

export const idleMedia: Media = {
  probe: async () => null, open: async () => "sid", occupied: async () => false, close: async () => undefined,
  rooms: async () => [], participants: async () => [], remove: async () => undefined,
};

export interface Role { name: string; appName: string; pool: Pool; app: ReturnType<typeof buildApp> }
// `completed` is judged at the viewer's COMMIT (a database predicate), not at the HTTP reply; `response` settles later.
export type Verdict<T> = { kind: "completed"; response: Promise<T>; friendBlocked: number } | { kind: "coupled"; blockedBy: string };

// One line for assertions: "completed:<status>:<friend requests still blocked>" or "coupled:<role waited on>".
export async function outcome(verdict: Verdict<{ statusCode: number }>): Promise<string> {
  return verdict.kind === "coupled" ? `coupled:${verdict.blockedBy}`
    : `completed:${(await verdict.response).statusCode}:${verdict.friendBlocked}`;
}

const BLOCKED_BY = `
  SELECT a.pid FROM pg_stat_activity a WHERE a.application_name = $1 AND a.datname = current_database()
  AND EXISTS (SELECT 1 FROM unnest(pg_blocking_pids(a.pid)) AS b(pid) JOIN pg_stat_activity o ON o.pid = b.pid
    WHERE $2::text IS NULL OR o.application_name = $2)`;

export class PairLockScenario {
  private readonly roles = new Map<string, Role>();
  private readonly held: Array<{ client: PoolClient; open: boolean }> = [];
  private readonly requests: Array<Promise<unknown>> = [];

  // `overrides` is applied to every role's config (T-029 S2a: CONSENT_V3_ENABLED for the v3 routes).
  // `media` replaces the idle media transport of every role (T-029 S3a: a stateful room stub whose RPCs a test can park).
  // `log` receives the log lines of every role (test-log-lines.ts).
  constructor(private readonly suite: Suite, private readonly overrides: Partial<Suite["config"]> = {},
    private readonly media: Media = idleMedia, private readonly log?: (line: string) => void) {}

  role(name: string): Role {
    const existing = this.roles.get(name);
    if (existing) return existing;
    const appName = `t029_${name}_${this.suite.redisPrefix}`.slice(0, 63);
    const pool = new Pool({ connectionString: this.suite.config.DATABASE_URL, application_name: appName,
      connectionTimeoutMillis: TIMEOUT_MS });
    const push = { standard: async () => undefined, voip: async () => undefined };
    const app = buildApp({ config: { ...this.suite.config, ...this.overrides }, pool, redisPrefix: this.suite.redisPrefix, media: this.media, push,
      ...(this.log && { log: this.log }) });
    const role = { name, appName, pool, app };
    this.roles.set(name, role);
    return role;
  }

  send(role: Role, method: HTTPMethods, url: string, user?: User, payload?: object, headers: Record<string, string> = {}) {
    return role.app.inject({ method, url, ...(payload ? { payload } : {}),
      headers: { ...(user ? { authorization: `Bearer ${user.sessionToken}` } : {}), ...headers } });
  }

  // Own connection of `role` that runs `statements` in a transaction and keeps it open until finish() or release().
  async hold(role: Role, statements: Array<string | [string, unknown[]]>) {
    const client = await role.pool.connect();
    const entry = { client, open: true };
    this.held.push(entry);
    await client.query("BEGIN");
    for (const statement of statements) {
      await (typeof statement === "string" ? client.query(statement) : client.query(statement[0], statement[1]));
    }
    return { release: async () => this.releaseOne(entry) };
  }

  private async releaseOne(entry: { client: PoolClient; open: boolean }) {
    if (!entry.open) return;
    entry.open = false;
    try { await entry.client.query("ROLLBACK"); } finally { entry.client.release(); }
  }

  // Start a request without awaiting it; finish() awaits it.
  start<T>(request: () => Promise<T>) {
    const handle = { done: false, promise: request().finally(() => { handle.done = true; }) };
    this.requests.push(handle.promise.catch(() => undefined));
    return handle;
  }

  async blockedBackends(role: Role, behind?: Role): Promise<number[]> {
    return (await this.suite.pool.query<{ pid: number }>(BLOCKED_BY, [role.appName, behind?.appName ?? null]))
      .rows.map((row) => row.pid);
  }

  // The barrier: poll until a backend of `role` waits on a lock (held by `behind`, when given).
  async waitBlocked(role: Role, behind?: Role, handle?: { done: boolean }): Promise<void> {
    await this.until(`${role.name} blocked${behind ? ` behind ${behind.name}` : ""}`, async () => {
      if (handle?.done) throw new Error(`${role.name} request resolved before it blocked`);
      return (await this.blockedBackends(role, behind)).length > 0;
    });
  }

  // Park: start the request and wait until its backend is blocked. Fails if it resolves first.
  async park<T>(role: Role, request: () => Promise<T>, behind?: Role) {
    const handle = this.start(request);
    await this.waitBlocked(role, behind, handle);
    if (plant("latePark") && role.name === "friend" && parksLeft-- > 0) await nap(980);
    return handle;
  }

  // The oracle: run the viewer's request while the friend role is parked. It is "coupled" when the viewer's backend
  // ever waits on a friend backend, and "completed" when `committed` (a database predicate on the viewer's effect;
  // by default the reply, for refusals that write nothing) holds while the friend is still blocked.
  async observe<T>(viewer: Role, friend: Role, request: () => Promise<T>, committed?: () => Promise<boolean>,
    timeoutMs = TIMEOUT_MS): Promise<Verdict<T>> {
    const handle = this.start(request);
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if ((await this.blockedBackends(viewer, friend)).length > 0) return { kind: "coupled", blockedBy: friend.name };
      if (committed ? await committed() : handle.done) {
        if (plant("lateLook") && committed && looksLeft-- > 0) await nap(1_100);
        return { kind: "completed", response: handle.promise, friendBlocked: (await this.blockedBackends(friend)).length };
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
    throw new Error(`${viewer.name} request neither committed nor waited on ${friend.name} in ${timeoutMs} ms\n${await this.activity()}`);
  }

  async until(what: string, condition: () => Promise<boolean>, timeoutMs = TIMEOUT_MS) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await condition()) return;
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
    throw new Error(`timed out after ${timeoutMs} ms waiting for ${what}\n${await this.activity()}`);
  }

  async activity(): Promise<string> {
    const { rows } = await this.suite.pool.query(`SELECT application_name AS app, state, wait_event_type AS wait,
      pg_blocking_pids(pid)::text AS blockers, left(query, 60) AS query FROM pg_stat_activity
      WHERE datname = current_database() AND pid <> pg_backend_pid() AND application_name LIKE 't029\\_%'`);
    return rows.map((row) => JSON.stringify(row)).join("\n");
  }

  // Release every holder, let every request finish, then close the roles. Safe to call twice.
  async finish() {
    for (const entry of this.held) await this.releaseOne(entry);
    await Promise.allSettled(this.requests);
    for (const role of this.roles.values()) await role.app.close();
    for (const role of this.roles.values()) await role.pool.end();
    this.roles.clear();
    this.held.length = 0;
    this.requests.length = 0;
  }

  // Users sorted by account id, so a test can rely on the lock order ("X < F < V").
  async users(count: number): Promise<User[]> {
    const setup = this.role("setup");
    const made = await Promise.all(Array.from({ length: count }, async () => {
      const handle = `pl${String.fromCharCode(...[...String(++handleCounter)].map((digit) => 97 + Number(digit)))}`;
      const response = await this.send(setup, "POST", "/v1/accounts", undefined, { installId: randomUUID(), handle,
        clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true });
      if (response.statusCode !== 201) throw new Error(`register failed: ${response.statusCode}`);
      return RegisterResponse.parse(response.json());
    }));
    return made.sort((a, b) => (a.accountId < b.accountId ? -1 : 1));
  }

  async befriend(a: User, b: User): Promise<string> {
    const setup = this.role("setup");
    const sent = await this.send(setup, "POST", "/v1/friend-requests", a, { to: b.accountId, introPromptId: "new_here" });
    const request = FriendRequest.parse(sent.json());
    await this.send(setup, "POST", `/v1/friend-requests/${request.id}/actions`, b, { requestId: request.id, action: "accept" });
    const [low, high] = a.accountId < b.accountId ? [a, b] : [b, a];
    return (await this.suite.pool.query<{ id: string }>(
      "SELECT id FROM friendships WHERE account_a = $1 AND account_b = $2", [low.accountId, high.accountId])).rows[0]!.id;
  }

  // Friends who are warmed up, with consent switched on for each user in `on`.
  async callEnabled(a: User, b: User, on: User[] = [a, b]): Promise<string> {
    const id = await this.befriend(a, b);
    await this.suite.pool.query("UPDATE friendships SET since = clock_timestamp() - interval '25 hours' WHERE id = $1", [id]);
    for (const sender of [a, b]) await this.chat(id, sender);
    for (const user of on) {
      await this.send(this.role("setup"), "PUT", `/v1/friendships/${id}/call-consent`, user, { friendshipId: id, enabled: true });
    }
    return id;
  }

  chat(id: string, user: User, role = this.role("setup")) {
    return this.send(role, "POST", `/v1/friendships/${id}/messages`, user, { friendshipId: id, text: "hello" });
  }
}

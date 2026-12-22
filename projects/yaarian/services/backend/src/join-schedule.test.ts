import { createHash } from "node:crypto";
import { setImmediate as flush } from "node:timers/promises";

import { AccessToken } from "livekit-server-sdk";
import { Client, type Pool, type PoolClient, type QueryConfig } from "pg";
import { describe, expect, it, vi } from "vitest";

import { readConfig } from "./config.js";
import * as delivery from "./delivery.js";
import { drainDetached, joinChecker } from "./rooms/join-check.js";
import { joinClock, type Clock } from "./rooms/join-phases.js";
import type { Media } from "./rooms/media.js";
import { buildWebhookApp, WEBHOOK_PATH } from "./rooms/webhook.js";
import type { Services } from "./services.js";

type Reply = "ok" | "fail" | "unknown" | "silent";

class Deferred<T = void> {
  private resolve!: (value: T) => void;
  private reject!: (error: Error) => void;
  readonly promise = new Promise<T>((resolve, reject) => {
    this.resolve = resolve;
    this.reject = reject;
  });

  reply(outcome: Reply, value: T) {
    if (outcome === "ok") this.resolve(value);
    if (outcome === "fail") this.reject(new Error(outcome));
    if (outcome === "unknown") this.expire();
  }

  expire(error = new Error("unknown")) {
    this.reject(error);
  }
}

interface Timer { at: number; wake: () => void }

class ScheduleClock implements Clock {
  private time = 0;
  readonly timers = new Set<Timer>();

  now = () => this.time;
  schedule = (delay: number, wake: () => void) => {
    const timer = { at: this.time + delay, wake };
    this.timers.add(timer);
    return () => { this.timers.delete(timer); };
  };

  advance(to: number) {
    expect(to).toBeGreaterThanOrEqual(this.time);
    this.time = to;
  }

  deliver(timer: Timer) {
    expect(this.timers.delete(timer)).toBe(true);
    expect(this.time).toBeGreaterThanOrEqual(timer.at);
    timer.wake();
  }

  fire(at: number, index = 0) {
    const timer = [...this.timers].filter((candidate) => candidate.at === at)[index];
    if (!timer) throw new Error(`No armed deadline at ${at}`);
    this.deliver(timer);
  }

  expectDeadline(at: number | undefined) {
    this.expectDeadlines(...(at === undefined ? [] : [at]));
  }

  expectDeadlines(...times: number[]) {
    expect([...this.timers].map((timer) => timer.at).sort((a, b) => a - b)).toEqual(times);
  }
}

interface Event<E> {
  name: E;
  ready?(history: readonly E[]): boolean;
}

// Enumerate causal permutations by choosing each enabled event in turn. Cancelled callbacks,
// impossible replies and steps whose prerequisites failed are excluded by the family's predicates.
function schedules<E>(events: readonly Event<E>[], history: readonly E[] = []): (readonly E[])[] {
  const next = events.filter(({ name, ready }) => !history.includes(name) && (ready?.(history) ?? true));
  return next.length ? next.flatMap(({ name }) => schedules(events, [...history, name])) : [history];
}

// Later §10.4 families can supply their own events, deferred calls and prefix oracles.
async function replay<E>(schedule: readonly E[], fire: (event: E) => void, oracle: (prefix: readonly E[]) => void) {
  const prefix: E[] = [];
  oracle(prefix);
  for (const event of schedule) {
    fire(event);
    prefix.push(event);
    await flush();
    oracle(prefix);
  }
}

function precedes<E>(history: readonly E[], first: E, second: E) {
  return history.includes(first) && (!history.includes(second) || history.indexOf(first) < history.indexOf(second));
}

// Each acquisition can have its own SQL barrier and COMMIT reply. Writes take effect at server
// commit, even when the client gets an unknown outcome. Row locking is covered by family E.
class Transaction {
  readonly statements: string[] = [];
  readonly prelock: string[] = [];
  readonly commitSent = new Deferred();
  readonly gateSent = new Deferred();
  readonly gate = new Deferred();
  commitTimeout: number | undefined;
  private readonly commit = new Deferred();
  readonly writes: (() => void)[] = [];
  // Row locks the transaction holds; they end with its COMMIT (ok, unknown or fail) or its ROLLBACK.
  readonly ends: (() => void)[] = [];

  constructor(readonly stopBeforeGate?: RegExp, readonly acquire?: Deferred, readonly clock?: ScheduleClock) {}

  reply(outcome: Reply) {
    if (outcome === "ok" || outcome === "unknown") this.writes.forEach((write) => write());
    this.commit.reply(outcome, undefined);
    this.ends.forEach((end) => end());
  }

  expire(error?: Error) {
    this.commit.expire(error);
  }

  async waitForCommit() {
    this.commitSent.reply("ok", undefined);
    await this.commit.promise;
  }
}

const ID = "event_fixture";
const ROOM = "room_fixture";
const SID = "room_sid";
const IDENTITY = "participant_fixture";
const PARTICIPANT_SID = "participant_sid";
const NONCE = "room_nonce";
const DB_NOW = new Date(0);
type Inbox = { event_id: unknown; kind: unknown; room_name: unknown; room_sid: unknown; identity: unknown;
  participant_sid: unknown; state: "pending" | "done"; work: "check" | "remove"; attempts: number; alerted: boolean;
  receivedAt?: Date };
interface Session { client: number; step?: Transaction | undefined; lockTimeout: number }

// The inbox holds one row per event id (a fresh check for a replacement adds a second one). With a clock, a write to a
// row waits for its holder's end or for its own lock_timeout, like a server-side row lock; without one, nothing waits.
// Limit: only UPDATE and INSERT ... DO UPDATE wait. A second SELECT ... FOR UPDATE on a held row replaces the holder
// instead of waiting, as Postgres would make it wait; no family reaches that path yet (E's R10 retry runs after C).
function database(steps: (Transaction | undefined)[], decision?: Decision, work?: Deferred, clock?: ScheduleClock) {
  const inbox = new Map<string, Inbox>();
  const holders = new Map<string, { client: number; released: Deferred }>();
  const primary = () => inbox.get(ID);
  let retryAt: number | undefined;
  let nextClient = 0;
  const destroyed: { client: number; error: Error | true }[] = [];
  const unexpected: string[] = [];
  const call = { id: ROOM, caller: "caller", callee: "callee", friendship_id: "friendship",
    state: decision === "allowed" ? "accepted" : "ended",
    created_at: DB_NOW, ring_expires_at: DB_NOW, accepted_at: DB_NOW, room_ready_at: DB_NOW };
  // lock_seq is the advisory-key column added by S0b (D-164); the pair helper reads it, ascending, to key the locks.
  const accounts = [call.caller, call.callee].map((id, index) => ({ id, status: "active", declared_adult: true, lock_seq: index + 1 }));

  async function waitForRow(id: string, { client, lockTimeout }: Session) {
    const held = holders.get(id);
    if (!clock || !held || held.client === client) return;
    let cancel = () => {};
    const expired = new Promise<never>((_resolve, reject) => {
      cancel = clock.schedule(lockTimeout, () => reject(new Error("canceling statement due to lock timeout")));
    });
    try { await Promise.race([held.released.promise, expired]); } finally { cancel(); }
  }

  async function query(raw: string, args: unknown[] = [], staged?: (() => void)[], session?: Session) {
    const sql = raw.trim().replace(/\s+/g, " ");
    const timeout = /^SET LOCAL lock_timeout = (\d+)$/.exec(sql);
    if (timeout && session) session.lockTimeout = Number(timeout[1]);
    if (session && /^(UPDATE livekit_inbox|INSERT INTO livekit_inbox .* DO UPDATE)/.test(sql)) await waitForRow(String(args[0]), session);
    if (clock && session?.step && /^SELECT event_id, kind, work, .* FOR UPDATE$/.test(sql)) {
      const id = String(args[0]);
      const released = new Deferred();
      holders.set(id, { client: session.client, released });
      session.step.ends.push(() => { holders.delete(id); released.reply("ok", undefined); });
    }
    const write = (apply: () => void) => {
      if (staged) staged.push(apply);
      else apply();
      return { rows: [] };
    };
    if (sql.startsWith("INSERT INTO livekit_inbox")) {
      const fallback = sql.includes("ON CONFLICT (event_id) DO UPDATE");
      // Intake has seven values (kind and creation time after the id), a fresh check four, and U eight.
      const [event_id, ...fields] = args;
      const [room_name, room_sid, identity, participant_sid] = args.length === 7 ? fields.slice(2) : fields;
      return write(() => {
        const row = inbox.get(String(event_id));
        if (!row) inbox.set(String(event_id), { event_id, kind: args.length === 7 ? fields[0] : "participant_joined",
          room_name, room_sid, identity, participant_sid, state: "pending", work: fallback ? "remove" : "check",
          attempts: 0, alerted: false });
        else if (fallback && row.state === "pending") row.work = "remove";
        const saved = inbox.get(String(event_id))!;
        if (fallback && fields[4] instanceof Date) {
          if (!saved.receivedAt || fields[4] < saved.receivedAt) saved.receivedAt = fields[4];
          saved.attempts = Math.max(saved.attempts, Number(fields[5]));
          saved.alerted ||= fields[6] === true;
        }
      });
    }
    if (sql.startsWith("UPDATE livekit_inbox SET state = 'done'")) return write(() => {
      const row = inbox.get(String(args[0]));
      if (row?.state === "pending") row.state = "done";
    });
    if (sql.startsWith("UPDATE livekit_inbox SET work = 'remove'")) return write(() => {
      const row = inbox.get(String(args[0]));
      if (row) row.work = "remove";
    });
    if (sql.startsWith("INSERT INTO room_cleanup")) return write(() => { retryAt ??= DB_NOW.getTime(); });
    if (sql.startsWith("UPDATE room_cleanup SET retry_at")) return write(() => { if (retryAt !== undefined) retryAt = 0; });
    if (sql.startsWith("DELETE FROM room_cleanup")) return write(() => { retryAt = undefined; });
    if (sql.startsWith("SELECT 1 FROM room_cleanup")) {
      await work?.promise;
      return { rows: retryAt === 0 ? [{}] : [] };
    }
    if (sql.startsWith("SELECT event_id, kind, work,")) {
      return { rows: [...inbox.values()].filter((row) => row.state === "pending" && (!args.length || row.event_id === args[0])) };
    }
    if (sql.startsWith("SELECT c.room_nonce")) {
      return { rows: decision === "ignored" ? [] : [{ sid: SID, nonce: NONCE, provisioning: null, cleanup: retryAt !== undefined }] };
    }
    if (sql.startsWith("SELECT caller, callee") || sql.startsWith("SELECT * FROM calls")) return { rows: [call] };
    // The S0b pair helper (D-164): it reads the two accounts' lock_seq, then takes the transaction-scoped advisory keys.
    if (sql.startsWith("SELECT lock_seq FROM accounts")) return { rows: accounts.map(({ lock_seq }) => ({ lock_seq })) };
    if (/^SELECT pg_advisory_xact_lock(_shared)?\(/.test(sql)) return { rows: [] };
    if (sql.startsWith("SELECT * FROM accounts")) return { rows: accounts };
    // D-215: the join-check prelock's transitional account KEY SHARE (shareAccountRows, until S5d) selects the two call accounts.
    if (sql.startsWith("SELECT 1 FROM accounts WHERE id = ANY($1)") && sql.endsWith("FOR KEY SHARE")) return { rows: accounts.map(() => ({ "?column?": 1 })) };
    if (sql.startsWith("SELECT * FROM friendships")) return { rows: [{
      id: call.friendship_id, removed_at: null, warmed_up_at: DB_NOW, account_a: call.caller, account_b: call.callee,
    }] };
    // F-T-029-1423 (D-217): the join check reads warm-up through the one projection; the mock friendship is warm, as before.
    if (sql.startsWith("SELECT friendship_warmed(")) return { rows: [{ warmed: true }] };
    if (sql.startsWith("SELECT account_id FROM consents")) return { rows: accounts.map(({ id }) => ({ account_id: id })) };
    if (sql.startsWith("SELECT account_id FROM call_participants")) return { rows: [{ account_id: call.callee }] };
    if (sql.startsWith("SELECT identity FROM call_participants")) return { rows: [{ identity: IDENTITY }] };
    if (sql === "SELECT clock_timestamp() AS now") return { rows: [{ now: DB_NOW }] };
    if (sql.startsWith("UPDATE livekit_inbox SET attempts")) return write(() => {
      const row = inbox.get(String(args[0]));
      if (row?.state === "pending") row.attempts++;
    });
    if (sql.startsWith("UPDATE livekit_inbox SET alerted")) {
      const row = inbox.get(String(args[0]));
      const nextAttempts = (row?.attempts ?? 0) + (staged?.length ? 1 : 0);
      if (!row || row.alerted || nextAttempts < Number(args[1])) return { rows: [] };
      write(() => { row.alerted = true; });
      return { rows: [{ event_id: row.event_id }] };
    }
    if (/^(SET LOCAL |DELETE FROM livekit_inbox WHERE state |SELECT (1|id) FROM calls|SELECT 1 FROM blocks |SELECT stale_sid FROM room_cleanup |SELECT nonce, kind, state FROM room_provisioning)/.test(sql)) {
      return { rows: [] };
    }
    unexpected.push(sql);
    throw new Error(`Unmatched fixture SQL: ${sql}`);
  }

  const pool = {
    query,
    connect: async () => {
      const client = nextClient++;
      const step = steps.shift();
      if (step?.acquire) await step.acquire.promise;
      const writes = step?.writes ?? [];
      const session: Session = { client, step, lockTimeout: 0 };
      return Object.assign(Object.create(Client.prototype) as PoolClient, {
        query: async (request: string | (QueryConfig & { query_timeout: number }), args: unknown[]) => {
          const { text: sql, values, query_timeout } = typeof request === "string"
            ? { text: request, values: args, query_timeout: undefined } : request;
          const expires = (pending: Promise<void>, expire: (error: Error) => void) => {
            const cancel = query_timeout && step?.clock?.schedule(query_timeout, () => expire(new Error("Query read timeout")));
            return pending.finally(() => { if (cancel) cancel(); });
          };
          // F-T-029-1842: each of the first three advisory waits needs a fresh budget.
          if (step && step.prelock.length < 7) {
            if (sql.startsWith("SELECT lock_seq") && !step.prelock.length) step.prelock.push("seq");
            if (step.prelock.length && sql.startsWith("SET LOCAL lock_timeout")) step.prelock.push("limit");
            if (sql.startsWith("SELECT pg_advisory_xact_lock_shared")) step.prelock.push("key");
          }
          if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(sql)) step?.statements.push(sql);
          if (sql === "ROLLBACK") step?.ends.forEach((end) => end());
          if (sql === "BEGIN" || sql === "ROLLBACK") return { rows: [] };
          if (sql === "COMMIT") {
            if (step) {
              step.commitTimeout = query_timeout;
              await expires(step.waitForCommit(), (error) => step.expire(error));
            }
            else writes.forEach((write) => write());
            return { rows: [] };
          }
          const result = await query(sql, values, writes, session);
          if (step?.stopBeforeGate?.test(sql)) {
            step.gateSent.reply("ok", undefined);
            await expires(step.gate.promise, (error) => step.gate.expire(error));
          }
          return result;
        },
        release: (error?: Error | boolean) => { if (error) destroyed.push({ client, error }); },
      });
    },
  } as unknown as Pool;
  return { pool, destroyed, unexpected, receivedAt: () => primary()?.receivedAt,
    claimState: () => ({ attempts: primary()?.attempts ?? 0, alerted: primary()?.alerted ?? false }),
    read: (id = ID) => {
      const row = inbox.get(id);
      return { inbox: row?.state === "done" ? "done" : row && `pending/${row.work}`, retryAt };
    } };
}

function observe<T>(clock: Clock, promise: Promise<T>) {
  let settled: { at: number; value: T } | { at: number; error: unknown } | undefined;
  void promise.then((value) => { settled = { at: clock.now(), value }; },
    (error: unknown) => { settled = { at: clock.now(), error }; });
  return () => settled;
}

const D = 5_000;
const EARLY = 4_000;
const DC = 6_000;

function config() {
  return readConfig({ DEPLOY_ENV: "test", JOIN_CHECK_LOCK_WAIT_MS: String(D) });
}

async function sendJoin(app: ReturnType<typeof buildWebhookApp>, runtime: ReturnType<typeof config>, id = ID) {
  const payload = JSON.stringify({ id, event: "participant_joined", createdAt: Math.floor(Date.now() / 1000),
    room: { name: ROOM, sid: SID }, participant: { identity: IDENTITY, sid: PARTICIPANT_SID } });
  const token = new AccessToken(runtime.LIVEKIT_API_KEY, runtime.LIVEKIT_API_SECRET, { ttl: 60 });
  token.sha256 = createHash("sha256").update(payload).digest("base64");
  const authorization = await token.toJwt();
  return (await app.inject({ method: "POST", url: WEBHOOK_PATH,
    headers: { authorization, "content-type": "application/webhook+json" }, payload })).statusCode;
}

function useClock(clock: ScheduleClock) {
  const now = vi.spyOn(joinClock, "now").mockImplementation(clock.now);
  const scheduleTimer = vi.spyOn(joinClock, "schedule").mockImplementation(clock.schedule);
  // Slice 1d-iii's fallback computes its write deadline directly from performance.now().
  const performanceNow = vi.spyOn(performance, "now").mockImplementation(clock.now);
  return () => { now.mockRestore(); scheduleTimer.mockRestore(); performanceNow.mockRestore(); };
}

type IntakeEvent = "ADV(D)" | "FIRE(D)" | "I";
const intakeCases = (["ok", "fail", "silent"] as const).flatMap((reply) =>
  schedules<IntakeEvent>([
    { name: "ADV(D)", ready: (h) => !h.includes("I") },
    { name: "FIRE(D)", ready: (h) => h.includes("ADV(D)") && !h.includes("I") },
    { name: "I", ready: () => reply !== "silent" },
  ]).map((schedule) => ({ reply, schedule })));

describe("A0 intake", () => {
  it.each(intakeCases)("$reply $schedule", async ({ reply, schedule }) => {
    const clock = new ScheduleClock();
    const intake = new Transaction();
    const { pool } = database([intake]);
    const runtime = config();
    const restoreClock = useClock(clock);
    const decisions: number[] = [];
    const removals: string[] = [];
    const app = buildWebhookApp({
      pool, config: runtime,
      check: async (_id, deadline) => { decisions.push(deadline); return "allowed"; },
      failClosed: async ({ id }) => { removals.push(id); },
    });
    try {
      const request = sendJoin(app, runtime);
      const settled = observe(clock, request);
      expect(await Promise.race([intake.commitSent.promise, request])).toBeUndefined();
      await replay(schedule, (event) => {
        if (event === "I") {
          if (clock.now() < D) clock.advance(EARLY);
          intake.reply(reply);
        }
        if (event === "ADV(D)") clock.advance(D);
        if (event === "FIRE(D)") clock.fire(D);
      }, (history) => {
        const accepted = reply === "ok" && precedes(history, "I", "ADV(D)");
        const answered = history.includes("I") || history.includes("FIRE(D)");
        expect(decisions).toEqual(accepted ? [D] : []);
        expect(removals).toEqual(answered && !accepted ? [ID] : []);
        expect(settled()).toEqual(answered ? {
          at: history.includes("ADV(D)") ? D : EARLY, value: accepted ? 204 : 503,
        } : undefined);
        clock.expectDeadline(answered ? undefined : D);
      });
    } finally {
      restoreClock();
      await app.close();
    }
  });
});

type Decision = "allowed" | "denied" | "ignored";
type DecisionEvent = "ADV(D)" | "FIRE(D)" | "G" | "ADV(Dc)" | "FIRE(Dc)" | "C" | "X";
const decisions = ["allowed", "denied", "ignored"] as const;

function decisionSchedules(commit: Reply, cleanup: Reply, decision: Decision) {
  const passed = (h: readonly DecisionEvent[]) => precedes(h, "G", "ADV(D)");
  return schedules<DecisionEvent>([
    { name: "ADV(D)", ready: (h) => !h.includes("C") },
    { name: "FIRE(D)", ready: (h) => h.includes("ADV(D)") && !h.includes("G") },
    { name: "G" },
    { name: "ADV(Dc)", ready: (h) => passed(h) && h.includes("ADV(D)") && !h.includes("C") },
    { name: "FIRE(Dc)", ready: (h) => h.includes("ADV(Dc)") && !h.includes("C") },
    { name: "C", ready: (h) => passed(h) && commit !== "silent" },
    { name: "X", ready: (h) => decision !== "ignored" && h.includes("C") && commit === "ok" && cleanup !== "silent" },
  ]);
}

interface DecisionCase {
  decision: Decision;
  commit: Reply;
  cleanup: Reply;
  schedule: readonly DecisionEvent[];
}

const decisionCases: DecisionCase[] = [];
for (const decision of decisions) {
  for (const commit of ["ok", "fail", "unknown", "silent"] as const) {
    const cleanups = commit === "ok" && decision !== "ignored" ? ["ok", "fail", "silent"] as const : ["silent"] as const;
    for (const cleanup of cleanups) {
      for (const schedule of decisionSchedules(commit, cleanup, decision)) {
        // Enumerate each rollback once. Neither COMMIT nor X will be sent.
        if (!precedes(schedule, "G", "ADV(D)") && commit !== "silent") continue;
        decisionCases.push({ decision, commit, cleanup, schedule });
      }
    }
  }
}

describe("A decision and detached cleanup", () => {
  it.each(decisionCases)("$decision $commit $cleanup $schedule", async ({ decision, commit, cleanup, schedule }) => {
    const clock = new ScheduleClock();
    const work = new Deferred();
    const transaction = new Transaction(/^UPDATE livekit_inbox SET (state = 'done'|work = 'remove')/);
    const db = database(decision === "ignored" ? [undefined, transaction] : [undefined, undefined, transaction], decision, work);
    const runtime = config();
    const restoreClock = useClock(clock);
    const warnings = vi.fn();
    const close = vi.fn<Media["close"]>().mockResolvedValue(undefined);
    let listed = false;
    const rooms = vi.fn<Media["rooms"]>(async () => {
      if (decision !== "ignored" && !listed) {
        listed = true;
        return [{ name: ROOM, sid: SID, metadata: NONCE }];
      }
      throw new Error("removal list unavailable");
    });
    const services: Services = {
      pool: db.pool, config: runtime, delivery: new delivery.Delivery(undefined, warnings),
      media: { rooms, close, open: vi.fn(), occupied: vi.fn(), participants: vi.fn(), probe: vi.fn(), remove: vi.fn() },
      rate: {} as Services["rate"], warnRoomCleanup: vi.fn(),
    };
    const check = joinChecker(services);
    const failClosed = vi.fn(check.failClosed);
    const outcomes: string[] = [];
    const app = buildWebhookApp({
      pool: db.pool, config: runtime, failClosed,
      check: async (id, deadline) => {
        const outcome = await check.check(id, deadline);
        outcomes.push(outcome);
        return outcome;
      },
    });
    const registered: number[] = [];
    let dispatched = 0;
    const realChange = delivery.change;
    const observeChange = vi.spyOn(delivery, "change").mockImplementation(function <T>(
      pool: Pool, operation: (client: PoolClient, deliver: delivery.Deliver) => Promise<T>,
      options?: Parameters<typeof realChange<T>>[2],
    ) {
      return realChange(pool, (client, deliver) => {
        const required = deliver.required;
        deliver.required = (action) => {
          registered.push(clock.now());
          required(() => { dispatched += 1; return action(); });
        };
        // An already-warmed allowed fixture has no cleanup. Keep the original schedules'
        // required-work latch to exercise the same production sink for that outcome.
        if (decision === "allowed") deliver.required(() => work.promise);
        return operation(client, deliver);
      }, options);
    });
    try {
      const request = sendJoin(app, runtime);
      const settled = observe(clock, request);
      expect(await Promise.race([transaction.gateSent.promise, request])).toBeUndefined();
      await replay(schedule, (event) => {
        switch (event) {
          case "G":
            if (clock.now() < D) clock.advance(EARLY);
            transaction.gate.reply("ok", undefined);
            break;
          case "ADV(D)": clock.advance(D); break;
          case "FIRE(D)": clock.fire(D); break;
          case "ADV(Dc)": clock.advance(DC); break;
          case "FIRE(Dc)": clock.fire(DC); break;
          case "C": transaction.reply(commit); break;
          case "X": work.reply(cleanup, undefined); break;
        }
      }, (history) => {
        const gated = history.includes("G");
        const passed = precedes(history, "G", "ADV(D)");
        const replied = history.includes("C");
        const confirmed = replied && commit === "ok";
        const committed = confirmed || (replied && commit === "unknown");
        const successful = confirmed && !history.includes("ADV(Dc)");
        const answered = replied || (gated && !passed) || history.includes("FIRE(D)") || history.includes("FIRE(Dc)");
        const at = history.includes("ADV(Dc)") ? DC : history.includes("ADV(D)") ? D : EARLY;
        const failedClosed = answered && !successful;
        const cleaned = history.includes("X") && cleanup === "ok";
        expect(db.unexpected).toEqual([]);
        expect(settled()).toEqual(answered ? { at, value: successful ? 204 : 503 } : undefined);
        expect(failClosed).toHaveBeenCalledTimes(failedClosed ? 1 : 0);
        if (failedClosed) expect(failClosed).toHaveBeenCalledWith(expect.objectContaining({ id: ID, roomName: ROOM }));
        expect(rooms).toHaveBeenCalledTimes(Number(decision !== "ignored") + Number(failedClosed || successful && decision === "denied"));
        expect(outcomes).toEqual(successful ? [decision] : []);
        if (decision === "allowed") expect(transaction.prelock).toEqual(["seq", "limit", "key", "limit", "key", "limit", "key"]);
        expect(transaction.statements).toEqual(gated ? ["BEGIN", passed ? "COMMIT" : "ROLLBACK"] : ["BEGIN"]);
        expect(transaction.commitTimeout).toBe(passed ? 7500 : undefined);
        expect(dispatched).toBe(confirmed ? registered.length : 0);
        expect(warnings).toHaveBeenCalledTimes(history.includes("X") && cleanup === "fail" ? 1 : 0);
        expect(close).toHaveBeenCalledTimes(decision === "denied" && cleaned ? 1 : 0);
        expect(db.read()).toEqual({
          inbox: committed && decision !== "denied" ? "done" : failedClosed || committed ? "pending/remove" : "pending/check",
          retryAt: committed && decision === "denied" && !cleaned ? 0 : undefined,
        });
        if (history.length === schedule.length) expect(registered).toEqual(decision === "ignored" ? [] : [0]);
        clock.expectDeadline(answered ? undefined : passed ? DC : D);
      });
    } finally {
      observeChange.mockRestore();
      restoreClock();
      await app.close();
    }
  });
});

const target = { id: ID, roomName: ROOM, roomSid: SID, identity: IDENTITY, participantSid: PARTICIPANT_SID };
const offline = async () => { throw new Error("unavailable"); };

type Boundary = "ADV" | "FIRE" | "reply";

function boundarySchedules(reply: Reply = "ok") {
  return schedules<Boundary>([
    { name: "ADV", ready: (h) => !h.includes("reply") },
    { name: "FIRE", ready: (h) => h.includes("ADV") && !h.includes("reply") },
    { name: "reply", ready: () => reply !== "silent" },
  ]);
}

describe("B removal", () => {
  const cases = ["rooms", "participants", "remove"].flatMap((held) =>
    (["ok", "fail", "silent"] as const).flatMap((reply) =>
      boundarySchedules(reply).map((schedule) => ({ held, reply, schedule }))));
  it.each(cases)("$held $reply $schedule", async ({ held, reply, schedule }) => {
    const clock = new ScheduleClock();
    const restore = useClock(clock);
    const rpc = new Deferred();
    const calls: string[] = [];
    const store = database([]);
    const svc = { pool: store.pool, config: config(), warnRoomCleanup() {}, media: {
      async rooms() {
        calls.push("rooms");
        if (held === "rooms") { await rpc.promise; return []; }
        return calls.length > 3 ? [] : [{ name: ROOM, sid: SID }];
      },
      async participants() {
        calls.push("participants");
        if (held === "participants") { await rpc.promise; return []; }
        return [{ identity: IDENTITY, sid: PARTICIPANT_SID }];
      },
      async remove() { calls.push("remove"); await rpc.promise; },
    } } as unknown as Services;
    try {
      const settled = observe(clock, joinChecker(svc).failClosed(target));
      await flush();
      const initial = [...calls];
      await replay(schedule, (event) => {
        if (event === "ADV") clock.advance(5000);
        if (event === "FIRE" && !settled()) clock.fire(5000);
        if (event === "reply") rpc.reply(reply, undefined);
      }, (h) => {
        const onTime = precedes(h, "reply", "ADV");
        const done = onTime && (reply === "ok" || held === "remove");
        const answered = h.includes("reply") || h.includes("FIRE");
        expect(calls).toEqual(onTime && held === "remove" ? [...initial, "rooms"] : initial);
        expect(settled()).toEqual(answered ? { at: onTime ? 0 : 5000, value: undefined } : undefined);
        expect(store.read().inbox).toBe(answered && !done ? "pending/remove" : undefined);
        expect(store.claimState().attempts).toBe(Number(answered && !done));
      });
      expect(store.unexpected).toEqual([]);
    } finally { restore(); }
  });
});

describe("C record chain and D claims", () => {
  const cases = ["U-", "U~", "S-", "K+", "K-", "K~", "S0"].flatMap((step) =>
    boundarySchedules().map((schedule) => ({ step, schedule })));
  it.each(cases)("$step $schedule", async ({ step, schedule }) => {
    const clock = new ScheduleClock();
    const restore = useClock(clock);
    const upsert = new Transaction();
    const claim = new Transaction(step === "S-" ? /SET attempts/ : undefined);
    const store = database([upsert, claim]);
    let warningCalls = 0;
    const svc = { pool: store.pool, config: { ...config(), ROOM_CLEANUP_ALERT_ATTEMPTS: step === "S0" ? 2 : 1 },
      media: { rooms: offline }, warnRoomCleanup() { warningCalls++; } } as unknown as Services;
    const failUpsert = step.startsWith("U");
    const reachClaim = !failUpsert && step !== "S-";
    const reply = step.endsWith("~") ? "unknown" : step.endsWith("-") ? "fail" : "ok";
    try {
      const settled = observe(clock, joinChecker(svc).failClosed(target));
      await flush();
      if (!failUpsert) upsert.reply("ok");
      await flush();
      await replay(schedule, (event) => {
        if (event === "ADV") clock.advance(2500);
        if (event === "FIRE" && !settled()) clock.fire(2500);
        if (event === "reply") {
          if (step === "S-") claim.gate.reply("fail", undefined);
          else (failUpsert ? upsert : claim).reply(reply);
        }
      }, (h) => {
        const replied = h.includes("reply");
        const claimCommits = reachClaim && replied && reply !== "fail";
        expect(upsert.statements).toEqual(["BEGIN", "COMMIT"]);
        expect(claim.statements).toEqual(failUpsert ? [] : reachClaim ? ["BEGIN", "COMMIT"] :
          replied ? ["BEGIN", "ROLLBACK"] : ["BEGIN"]);
        expect(store.read().inbox).toBe(!failUpsert || (replied && reply === "unknown") ? "pending/remove" : undefined);
        expect(warningCalls).toBe(Number(reachClaim && step !== "S0"));
        expect(store.claimState()).toEqual({ attempts: Number(claimCommits), alerted: claimCommits && step !== "S0" });
        expect(settled()).toEqual(replied || h.includes("FIRE") ?
          { at: h.includes("ADV") ? 2500 : 0, value: undefined } : undefined);
      });
      await drainDetached(svc);
      if (reachClaim) {
        await joinChecker(svc).failClosed(target);
        expect(warningCalls).toBe(step === "K-" ? 2 : 1);
        expect(store.claimState()).toEqual({ attempts: step === "K-" ? 1 : 2, alerted: true });
      }
      expect(store.unexpected).toEqual([]);
    } finally { restore(); }
  });
});

it("AT-r10-alerts: admission, overflow and close emit aggregate counts", async () => {
  const clock = new ScheduleClock();
  const restore = useClock(clock);
  const pool = { connect: offline } as unknown as Pool;
  const runtime = config();
  const svc = { pool, config: runtime, media: { rooms: offline }, warnRoomCleanup() {} } as unknown as Services;
  const lines: string[] = [];
  const app = buildWebhookApp({ pool, config: runtime, ...joinChecker(svc), log: (line) => lines.push(line) });
  const counts = () => lines.map((line) => JSON.parse(line) as { error: string; count?: number })
    .filter((line) => line.error === "livekit_removal_unpersisted").map((line) => line.count);
  try {
    for (let index = 0; index < 257; index++) expect(await sendJoin(app, runtime, `event_${index}`)).toBe(503);
    expect(counts()).toEqual(Array<number>(257).fill(1));
    clock.expectDeadlines(...Array<number>(256).fill(1000));
  } finally {
    await app.close();
    restore();
  }
  expect(counts()).toEqual([...Array<number>(257).fill(1), 256]);
  clock.expectDeadlines();
});

describe("C silent calls", () => {
  const cases = ["U", "S", "K"].flatMap((held) => schedules<"ADV" | "FIRE" | "expiry">([
    { name: "ADV" },
    { name: "FIRE", ready: (h) => h.includes("ADV") && !h.includes("expiry") },
    { name: "expiry", ready: (h) => h.includes("ADV") },
  ]).map((schedule) => ({ held, schedule })));

  it.each(cases)("$held $schedule", async ({ held, schedule }) => {
    const clock = new ScheduleClock();
    const restore = useClock(clock);
    const u = new Transaction(/INSERT INTO livekit_inbox/, undefined, clock);
    const sk = new Transaction(held === "S" ? /SET attempts/ : undefined, undefined, clock);
    const store = database([u, sk]);
    const warn = vi.fn();
    const admit = vi.fn();
    const svc = { pool: store.pool, config: { ...config(), ROOM_CLEANUP_ALERT_ATTEMPTS: 1 },
      media: { rooms: offline }, warnRoomCleanup: warn } as unknown as Services;
    const retries = joinChecker(svc).createRemovalRetries(admit);
    try {
      const settled = observe(clock, retries.failClosed(target));
      await flush();
      if (held !== "U") {
        u.gate.reply("ok", undefined);
        await flush();
        u.reply("ok");
        await flush();
      }
      await replay(schedule, (event) => {
        if (event === "ADV") clock.advance(2500);
        if (event === "FIRE") clock.fire(2500);
        if (event === "expiry") {
          const atExpiry = [...clock.timers].filter(({ at }) => at === 2500);
          clock.deliver(atExpiry.at(-1)!);
        }
      }, (h) => {
        const expired = h.includes("expiry");
        expect(store.destroyed.map(({ client }) => client)).toEqual(expired ? [held === "U" ? 0 : 1] : []);
        expect(admit).toHaveBeenCalledTimes(Number(expired && held === "U"));
        expect(warn).toHaveBeenCalledTimes(Number(held === "K"));
        expect(store.read().inbox).toBe(held === "U" ? undefined : "pending/remove");
        expect(store.claimState()).toEqual({ attempts: 0, alerted: false });
        expect(u.statements).toEqual(held === "U" ? ["BEGIN"] : ["BEGIN", "COMMIT"]);
        expect(sk.statements).toEqual(held === "U" ? [] : held === "S" ? ["BEGIN"] : ["BEGIN", "COMMIT"]);
        expect(settled()).toEqual(expired || h.includes("FIRE") ? { at: 2500, value: undefined } : undefined);
      });
    } finally {
      if (held === "U") u.gate.reply("fail", undefined);
      if (held === "S") sk.gate.reply("fail", undefined);
      if (held === "K") sk.reply("fail");
      await flush();
      restore();
    }
  });
});

it("D retained claims advance across a silent retry and save the alert clock", async () => {
  const clock = new ScheduleClock();
  const restore = useClock(clock);
  const firstSeen = Date.now() - 59_000;
  const failed = new Transaction(/INSERT INTO livekit_inbox/);
  const silent = new Transaction(/INSERT INTO livekit_inbox/, undefined, clock);
  const store = database([failed, silent]);
  const warn = vi.fn();
  const admit = vi.fn();
  const svc = { pool: store.pool, config: { ...config(), ROOM_CLEANUP_ALERT_ATTEMPTS: 2 },
    media: { rooms: offline }, warnRoomCleanup: warn } as unknown as Services;
  const retries = joinChecker(svc).createRemovalRetries(admit);
  try {
    const initial = retries.failClosed({ ...target, firstSeen });
    await flush();
    failed.gate.reply("fail", undefined);
    await initial;
    clock.advance(1000);
    clock.fire(1000);
    await flush();
    expect(warn).not.toHaveBeenCalled();
    clock.advance(3500);
    clock.fire(3500);
    await flush();
    expect(store.destroyed.map(({ client }) => client)).toEqual([1]);
    clock.expectDeadline(5500);
    clock.advance(5500);
    clock.fire(5500);
    await flush();
    expect(admit).toHaveBeenCalledExactlyOnceWith(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(store.receivedAt()).toEqual(new Date(firstSeen));
    expect(store.claimState()).toEqual({ attempts: 2, alerted: true });
    await joinChecker(svc).failClosed(target);
    expect(warn).toHaveBeenCalledTimes(1);
    clock.expectDeadline(undefined);
  } finally {
    silent.gate.reply("fail", undefined);
    await flush();
    await retries.close();
    restore();
  }
});

it("F-T-019-1502 duplicate admission keeps one R10 timer, increasing backoff and one warning", async () => {
  const clock = new ScheduleClock();
  const restore = useClock(clock);
  const warnRoomCleanup = vi.fn();
  const svc = { pool: { connect: offline }, config: { ...config(), ROOM_CLEANUP_ALERT_ATTEMPTS: 2 },
    media: { rooms: offline }, warnRoomCleanup } as unknown as Services;
  const alerts: number[] = [];
  const retries = joinChecker(svc).createRemovalRetries((n) => alerts.push(n));
  try {
    await retries.failClosed(target);
    await retries.failClosed(target);
    expect(alerts).toEqual([1]);
    let at = 0;
    for (let i = 1; i <= 31; i++) {
      at += Math.min(i, 30) * 1000;
      clock.expectDeadline(at);
      clock.advance(at);
      clock.fire(at);
      await flush();
      expect(warnRoomCleanup).toHaveBeenCalledTimes(Number(i >= 2));
    }
  } finally {
    await retries.close();
    restore();
  }
  clock.expectDeadlines();
  expect(alerts).toEqual([1, 1]);
  expect(warnRoomCleanup).toHaveBeenCalledTimes(1);
});

// Family E (design 10.4): the decision COMMIT of an ended call is late, so the caller fails closed while the decision
// transaction still holds the inbox row. U, postpone, claim and complete wait on that row for their own 2 s lock cap.
type LockEvent = "ADV(L)" | "FIRE(L)" | "C" | "X";
const LOCK_CAP = DC + 2_000;
const RETRY_AT = LOCK_CAP + 1_000;
const crossPhaseCases = (["fails", "absent"] as const).flatMap((listing) => (["ok", "unknown"] as const).flatMap((commit) =>
  schedules<LockEvent>([
    { name: "ADV(L)" },
    { name: "FIRE(L)", ready: (h) => h.includes("ADV(L)") && !h.includes("C") },
    { name: "C" },
    { name: "X", ready: (h) => commit === "ok" && h.includes("C") },
  ]).map((schedule) => ({ listing, commit, schedule }))));

describe("E cross-phase: a late decision COMMIT under the row lock", () => {
  it.each(crossPhaseCases)("$listing $commit $schedule", async ({ listing, commit, schedule }) => {
    const clock = new ScheduleClock();
    const restoreClock = useClock(clock);
    const work = new Deferred();
    const transaction = new Transaction(/^UPDATE livekit_inbox SET work = 'remove'/);
    const db = database([undefined, undefined, transaction], "denied", work, clock);
    const runtime = config();
    const warnRoomCleanup = vi.fn();
    const close = vi.fn<Media["close"]>().mockResolvedValue(undefined);
    let listed = false;
    const rooms = vi.fn<Media["rooms"]>(async () => {
      if (!listed) { listed = true; return [{ name: ROOM, sid: SID, metadata: NONCE }]; }
      if (listing === "absent") return [];
      throw new Error("removal list unavailable");
    });
    const services: Services = {
      pool: db.pool, config: runtime, delivery: new delivery.Delivery(undefined, vi.fn()),
      media: { rooms, close, open: vi.fn(), occupied: vi.fn(), participants: vi.fn(), probe: vi.fn(), remove: vi.fn() },
      rate: {} as Services["rate"], warnRoomCleanup,
    };
    const admitted = vi.fn();
    const retries = joinChecker(services).createRemovalRetries(admitted);
    const app = buildWebhookApp({ pool: db.pool, config: runtime, check: joinChecker(services).check, failClosed: retries.failClosed });
    let dispatched = 0;
    // R6 at commit: the store as it is when the COMMIT lands, before any writer waiting on the row resumes.
    const atCommit: { store: ReturnType<typeof db.read>; attempts: number; dispatched: number; warned: number }[] = [];
    const realChange = delivery.change;
    const observeChange = vi.spyOn(delivery, "change").mockImplementation(function <T>(
      pool: Pool, operation: (client: PoolClient, deliver: delivery.Deliver) => Promise<T>,
      options?: Parameters<typeof realChange<T>>[2],
    ) {
      return realChange(pool, (client, deliver) => {
        const required = deliver.required;
        deliver.required = (action) => { required(() => { dispatched += 1; return action(); }); };
        return operation(client, deliver);
      }, options);
    });
    try {
      const settled = observe(clock, sendJoin(app, runtime));
      await transaction.gateSent.promise;
      clock.advance(EARLY);
      transaction.gate.reply("ok", undefined);
      await flush();
      clock.advance(DC);
      clock.fire(DC);
      await flush();
      await replay(schedule, (event) => {
        if (event === "ADV(L)") clock.advance(LOCK_CAP);
        if (event === "FIRE(L)") clock.fire(LOCK_CAP);
        if (event === "C") {
          // reply() applies the COMMIT's writes and releases the row in one synchronous step; the writers that waited on
          // it resume on a later tick. So this read is the state AT COMMIT, which U, postpone and complete cannot repair.
          transaction.reply(commit);
          atCommit.push({ store: db.read(), attempts: db.claimState().attempts, dispatched, warned: warnRoomCleanup.mock.calls.length });
        }
        if (event === "X") work.reply("ok", undefined);
      }, (h) => {
        const capped = h.includes("FIRE(L)");
        const landed = h.includes("C");
        const inCap = landed && !capped;
        // The chain ends at its cap, or when C releases the row: at the time then shown by the clock.
        const at = precedes(h, "ADV(L)", "C") ? LOCK_CAP : DC;
        // R6 at commit: the denial stands as pending/remove with its cleanup row due, whatever later writes repair, and
        // nothing is dispatched, claimed or warned before the COMMIT reply and the writers behind the lock are processed.
        expect(atCommit).toEqual(landed ? [{ store: { inbox: "pending/remove", retryAt: 0 }, attempts: 0, dispatched: 0, warned: 0 }] : []);
        // The eventual state. R9: U or complete stops at its cap; with an absent room a complete inside the cap ends done.
        expect(db.read()).toEqual({ retryAt: landed && !h.includes("X") ? 0 : undefined,
          inbox: listing === "absent" && inCap ? "done" : landed ? "pending/remove" : "pending/check" });
        expect(db.claimState().attempts).toBe(Number(listing === "fails" && inCap));
        // R10: only a failed U retains the target. R7: dispatch follows the COMMIT success reply, however late.
        expect(admitted).toHaveBeenCalledTimes(Number(listing === "fails" && capped));
        expect(dispatched).toBe(Number(landed && commit === "ok"));
        expect(close).toHaveBeenCalledTimes(Number(h.includes("X")));
        // The claim under the lock never reaches its threshold (default attempts), so it never warns.
        expect(warnRoomCleanup).not.toHaveBeenCalled();
        // R13: only a client-side expiry destroys a client; a lock timeout or a late COMMIT reply is an ordinary failure.
        expect(db.destroyed).toEqual([]);
        expect(settled()).toEqual(capped || inCap ? { at, value: 503 } : undefined);
        expect(db.unexpected).toEqual([]);
      });
      if (listing === "fails" && schedule.includes("FIRE(L)")) {
        // R10 retry: its U finds pending/remove, keeps the attempt it counted, and drops the entry.
        clock.advance(RETRY_AT);
        clock.fire(RETRY_AT);
        await flush();
        expect(db.read().inbox).toBe("pending/remove");
        expect(db.claimState().attempts).toBe(1);
        clock.expectDeadlines();
      }
      if (listing === "absent" && schedule.includes("FIRE(L)")) {
        await retries.retryInbox();
        expect(db.read().inbox).toBe("done");
      }
    } finally {
      work.reply("ok", undefined);
      await flush();
      observeChange.mockRestore();
      restoreClock();
      await retries.close();
      await app.close();
    }
  });
});

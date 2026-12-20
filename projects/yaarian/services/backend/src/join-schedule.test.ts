import { createHash } from "node:crypto";
import { setImmediate as flush } from "node:timers/promises";

import { AccessToken } from "livekit-server-sdk";
import type { Pool } from "pg";
import { describe, expect, it, vi } from "vitest";

import { readConfig } from "./config.js";
import { transact } from "./db.js";
import { change, type Deliver } from "./delivery.js";
import { JoinCheckError, joinClock, waitForPhase, type Clock } from "./rooms/join-phases.js";
import { buildWebhookApp, WEBHOOK_PATH } from "./rooms/webhook.js";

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
    if (outcome === "fail" || outcome === "unknown") this.reject(new Error(outcome));
    // A silent call has no reply event. A future expiry event can reject it as unknown.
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

  fire(at: number) {
    const timer = [...this.timers].find((candidate) => candidate.at === at);
    if (!timer) throw new Error(`No armed deadline at ${at}`);
    this.deliver(timer);
  }

  expectDeadline(at: number | undefined) {
    expect([...this.timers].map((timer) => timer.at)).toEqual(at === undefined ? [] : [at]);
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

// Only COMMIT is held in A0. Family A also holds the awaited transaction body and records its
// control statements. A committed change and the client's acknowledgement are independent.
function transaction(commit: Deferred) {
  const statements: string[] = [];
  const commitSent = new Deferred();
  const pool = {
    connect: async () => ({
      query: async (sql: string) => {
        if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") statements.push(sql);
        if (sql === "COMMIT") {
          commitSent.reply("ok", undefined);
          await commit.promise;
        }
      },
      release: () => undefined,
    }),
  } as unknown as Pool;
  return { pool, statements, commitSent };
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
    const intake = new Deferred();
    const { pool, commitSent } = transaction(intake);
    const config = readConfig({ DEPLOY_ENV: "test", JOIN_CHECK_LOCK_WAIT_MS: String(D) });
    const payload = JSON.stringify({ id: "event_fixture", event: "participant_joined",
      createdAt: Math.floor(Date.now() / 1000), room: { name: "room_fixture", sid: "room_sid" },
      participant: { identity: "participant_fixture", sid: "participant_sid" } });
    const token = new AccessToken(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET, { ttl: 60 });
    token.sha256 = createHash("sha256").update(payload).digest("base64");
    const authorization = await token.toJwt();
    const now = vi.spyOn(joinClock, "now").mockImplementation(clock.now);
    const scheduleTimer = vi.spyOn(joinClock, "schedule").mockImplementation(clock.schedule);
    const decisions: number[] = [];
    const removals: string[] = [];
    const app = buildWebhookApp({
      pool, config,
      check: async (_id, deadline) => { decisions.push(deadline); return "allowed"; },
      failClosed: async ({ id }) => { removals.push(id); },
    });
    try {
      const request = Promise.resolve(app.inject({ method: "POST", url: WEBHOOK_PATH,
        headers: { authorization, "content-type": "application/webhook+json" }, payload }))
        .then(({ statusCode }) => statusCode);
      const settled = observe(clock, request);
      // Wait for actual intake to send COMMIT, or report an early webhook response.
      expect(await Promise.race([commitSent.promise, request])).toBeUndefined();
      await replay(schedule, (event) => {
        if (event === "I") {
          if (clock.now() < D) clock.advance(EARLY);
          intake.reply(reply, undefined);
        }
        if (event === "ADV(D)") clock.advance(D);
        if (event === "FIRE(D)") clock.fire(D);
      }, (history) => {
        const accepted = reply === "ok" && precedes(history, "I", "ADV(D)");
        const answered = history.includes("I") || history.includes("FIRE(D)");
        expect(decisions).toEqual(accepted ? [D] : []);
        expect(removals).toEqual(answered && !accepted ? ["event_fixture"] : []);
        expect(settled()).toEqual(answered ? {
          at: history.includes("ADV(D)") ? D : EARLY, value: accepted ? 204 : 503,
        } : undefined);
        clock.expectDeadline(answered ? undefined : D);
      });
    } finally {
      now.mockRestore();
      scheduleTimer.mockRestore();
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
    const gate = new Deferred();
    const commitReply = new Deferred();
    const work = new Deferred();
    const { pool, statements } = transaction(commitReply);
    const registered: string[] = [];
    const dispatched: string[] = [];
    const cleanupRuns: string[] = [];
    let workErrors = 0;
    // Denial models an ended call. Family E adds concurrent writes and per-row locks.
    const store = { inbox: "pending/check", cleanupDue: false };
    const settled = observe(clock, waitForPhase<Decision>(D, (phase) => {
      async function decide(deliver?: Deliver) {
        if (deliver) {
          registered.push("cleanup");
          deliver.required(() => {
            cleanupRuns.push("cleanup");
            return work.promise;
          });
        }
        await gate.promise;
        return decision;
      }
      const hooks = { beforeCommit: phase.gate, afterCommit: phase.observeCommit };
      if (decision === "ignored") return transact(pool, () => decide(), hooks);
      return change(pool, (_db, deliver) => decide(deliver), {
        ...hooks,
        detach: (dispatch) => {
          dispatched.push("cleanup");
          void Promise.resolve().then(dispatch).catch(() => { workErrors += 1; });
        },
      });
    }, clock));
    await flush();

    await replay(schedule, (event) => {
      switch (event) {
        case "G":
          if (clock.now() < D) clock.advance(EARLY);
          gate.reply("ok", undefined);
          break;
        case "ADV(D)": clock.advance(D); break;
        case "FIRE(D)": clock.fire(D); break;
        case "ADV(Dc)": clock.advance(DC); break;
        case "FIRE(Dc)": clock.fire(DC); break;
        case "C":
          if (commit === "ok" || commit === "unknown") {
            store.inbox = decision === "denied" ? "pending/remove" : "done";
            store.cleanupDue = decision === "denied";
          }
          commitReply.reply(commit, undefined);
          break;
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
      const error = replied && !history.includes("FIRE(Dc)") && (commit === "fail" || commit === "unknown")
        ? new Error(commit) : new JoinCheckError();
      expect(settled()).toEqual(answered ? successful ? { at, value: decision } : { at, error } : undefined);
      expect(statements).toEqual(gated ? ["BEGIN", passed ? "COMMIT" : "ROLLBACK"] : ["BEGIN"]);
      expect(registered).toEqual(decision === "ignored" ? [] : ["cleanup"]);
      expect(dispatched).toEqual(confirmed ? registered : []);
      expect(cleanupRuns).toEqual(dispatched);
      expect(workErrors).toBe(history.includes("X") && cleanup === "fail" ? 1 : 0);
      expect(store).toEqual({
        inbox: !committed ? "pending/check" : decision === "denied" ? "pending/remove" : "done",
        cleanupDue: committed && decision === "denied",
      });
      clock.expectDeadline(answered ? undefined : passed ? DC : D);
    });
  });
});

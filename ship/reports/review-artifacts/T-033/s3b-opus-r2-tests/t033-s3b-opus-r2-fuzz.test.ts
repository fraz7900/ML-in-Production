/**
 * T-033 S3b, second fresh Opus review: random orders of events against the real controller, client, store and scope.
 * Timers run on the elapsed clock (as on a phone); the date may jump on its own. Copy into apps/mobile/__tests__/ to run.
 */
import { jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { app, BASE, Clock, DAY, HOUR, iso, type Sent } from "../test-support/pr200";
import { REGISTER_FORM } from "../test-support/scopeHarness";
import { sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const CHECK_MS = 61_000;
interface Due { at: number; delayMs: number; run: () => void }

class ElapsedClock extends Clock {
  due = new Map<number, Due>();
  next = 0;
  override schedule = (run: () => void, delayMs: number): (() => void) => {
    const id = (this.next += 1);
    this.due.set(id, { at: this.monotonicMs + delayMs, delayMs, run });
    return () => void this.due.delete(id);
  };
  override advance(ms: number): void {
    this.nowMs += ms;
    this.monotonicMs += ms;
    for (const [id, timer] of [...this.due].sort((a, b) => a[1].at - b[1].at)) {
      if (timer.at > this.monotonicMs || !this.due.has(id)) continue;
      this.due.delete(id);
      timer.run();
    }
  }
  checks = (): number => [...this.due.values()].filter((timer) => timer.delayMs === CHECK_MS).length;
}

function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Open { answer: (response: Response) => void; fail: () => void }

async function run(seed: number, steps: number, dateJumps: boolean) {
  const next = random(seed);
  const pick = <T,>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!;
  const clock = new ElapsedClock();
  const open = new Set<Open>();
  /** When this sign-in tried; a new sign-in starts its own count (another account, another limit on the server). */
  let at: number[] = [];
  const problems: string[] = [];
  const reached = { attempts: 0, checks: 0, registered: 0, signedOut: 0, liveness: 0 };
  let allowedToken = "";
  const h = app({
    clock,
    seed: { ...sessionOf("A"), expiresAt: iso(BASE + 5 * DAY) },
    reply: (sent: Sent) => {
      if (!sent.url.endsWith("/renew")) return Promise.resolve(new Response(null, { status: 204 }));
      const token = (sent.init.headers as Record<string, string>).Authorization!;
      if (token !== `Bearer ${allowedToken}`) problems.push("sent with a token that is not the signed-in one");
      reached.attempts += 1;
      at.push(clock.monotonicMs);
      return new Promise<Response>((resolve, reject) => {
        const entry: Open = {
          answer: (response) => { open.delete(entry); resolve(response); },
          fail: () => { open.delete(entry); reject(new Error("offline")); },
        };
        open.add(entry);
        sent.init.signal?.addEventListener("abort", () => entry.fail());
      });
    },
  });
  const current = (): string => {
    const { state } = h.auth.getView();
    return state.kind === "signedIn" ? state.session.sessionToken : "";
  };
  h.auth.subscribe(() => { allowedToken = current(); });
  await h.auth.load();
  await flush();
  for (let step = 0; step < steps && problems.length === 0; step += 1) {
    const roll = next();
    const first = [...open][0];
    let last = "";
    if (roll < 0.3) { clock.advance(pick([1000, 5000, 11_000, 30_000, 61_000, HOUR])); last = "advance"; }
    else if (roll < 0.5) { h.auth.onForeground(); last = "trigger"; }
    else if (roll < 0.62 && first) { first.fail(); last = "offline"; }
    else if (roll < 0.74 && first) { first.answer(new Response(null, { status: pick([500, 503, 502]) })); last = "5xx"; }
    else if (roll < 0.78 && first) { first.answer(new Response(null, { status: pick([429, 403]) })); last = "4xx"; }
    else if (roll < 0.81 && first) { first.answer(jsonResponse({ expiresAt: iso(clock.nowMs + pick([5, 30]) * DAY) }, 200)); last = "200"; }
    else if (roll < 0.82 && first) { first.answer(new Response(null, { status: 401 })); last = "401"; }
    else if (roll < 0.825) { void h.auth.signOut(); last = "sign-out"; }
    else if (roll < 0.83 && current() !== "") { void h.auth.sessionRejected(current()); last = "rejected"; }
    else if (roll < 0.9 && dateJumps) { clock.nowMs += pick([-3 * DAY, -HOUR, HOUR, 3 * DAY]); last = "date"; }
    await flush();
    const { state } = h.auth.getView();
    if (state.kind === "signedOut") {
      reached.signedOut += 1;
      if (clock.checks() > 0) problems.push(`a check is pending while signed out, after ${last}`);
      if (next() < 0.9) {
        at = [];
        await h.auth.register(REGISTER_FORM);
        await flush();
        reached.registered += 1;
      }
      continue;
    }
    if (state.kind !== "signedIn") continue;
    reached.checks += clock.checks();
    if (clock.checks() > 1) problems.push(`two checks pending, after ${last}`);
    const live = [...open].length;
    const recent = at.filter((ms) => clock.monotonicMs - ms < 60_000).length;
    if (!dateJumps && recent > 1) problems.push(`${recent} attempts within a minute, after ${last}`);
    // Liveness: after an attempt without an answer something must be left that tries again.
    if (!dateJumps && ["offline", "5xx"].includes(last) && live === 0) {
      const left = Date.parse(state.session.expiresAt) - clock.nowMs;
      if (left < 20 * DAY) {
        reached.liveness += 1;
        if (clock.checks() === 0) problems.push(`nothing is left that tries again, after ${last}`);
      }
    }
  }
  return { problems, reached };
}

test.each([["the date runs normally", false], ["the date jumps", true]])("random orders, %s", async (_name, dateJumps) => {
  const total = { attempts: 0, checks: 0, registered: 0, signedOut: 0, liveness: 0 };
  const failures: string[] = [];
  for (let seed = 1; seed <= 300; seed += 1) {
    const { problems, reached } = await run(seed, 150, dateJumps);
    for (const key of Object.keys(total) as (keyof typeof total)[]) total[key] += reached[key];
    if (problems.length > 0) failures.push(`seed ${seed}: ${problems.join("; ")}`);
  }
  process.stdout.write(`reached (${String(dateJumps)}): ${JSON.stringify(total)}\n`);
  expect(failures).toEqual([]);
  for (const count of Object.values(total)) if (!dateJumps) expect(count).toBeGreaterThan(50);
});

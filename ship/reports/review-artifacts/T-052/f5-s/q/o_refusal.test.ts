// Review O (565, 662): the real AuthController against a small model of the server, in random orders. Every request, question and
// connection is sampled by the server at one moment and answered at another. Nothing here decides by a clock of the app.
import { AuthController } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/session/authController";
import { SessionStore } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/session/sessionStore";
import { ScopeOwner } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/sync/sessionScope";
import { memoryStorage, sessionOf } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/storageFakes";
import { FakeClock } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/callFakes";
import { INSTALL_ID, ME } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";

const SEEDS = Number(process.env.SEEDS ?? 1500);
const flush = async (n = 3) => { for (let k = 0; k < n; k += 1) await new Promise((r) => setImmediate(r)); };
const dice = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed / 2147483648);

async function world(roll: () => number, loss: number) {
  const clock = new FakeClock();
  const w = { suspended: false, loss, seq: 0, changed: 0, questions: 0, lost: 0, denied: 0, accepts: 0, everSuspended: false };
  /** Newest server moment of which the app has heard "active". */
  let heard = 0; let evidence = 0; let evidence403 = 0; const wrong: string[] = []; const log: string[] = [];
  const at = () => clock.now() - 1765886400000;
  const session = { ...sessionOf("A", ME), expiresAt: new Date(clock.now() + 365 * 86_400_000).toISOString() };
  const store = new SessionStore(memoryStorage({ "yaarian.installId": INSTALL_ID, "yaarian.session": JSON.stringify(session) }), () => INSTALL_ID);
  const scopes = new ScopeOwner({ forSession: () => ({}) } as never, () => undefined);
  const later = (ms: number, run: () => void) => void clock.setTimer(run, ms);
  let extra: number | null = null;
  const status = (_token: string) => new Promise<any>((good, bad) => {
    w.questions += 1; log.push(`${at()} Q${w.questions}`);
    if (roll() < w.loss) { w.lost += 1; if (roll() < 0.5) later(20, () => bad(new Error("offline"))); return; }
    const out = extra ?? Math.floor(roll() * 3000);
    later(out, () => {
      const seq = ++w.seq; const suspended = w.suspended;
      later(extra ?? Math.floor(roll() * 5000), () => {
        log.push(`${at()} A ${suspended ? "suspended" : "active"}`);
        if (suspended) evidence = seq; else heard = Math.max(heard, seq);
        good(suspended ? { status: "suspended", until: null, reason: "rules" } : { status: "active" });
      });
    });
  });
  const auth = new AuthController(store, async () => { throw new Error("unused"); }, (() => new Date(clock.now())) as never, scopes, {
    api: { renewSession: async () => ({ expiresAt: new Date(clock.now() + 365 * 86_400_000).toISOString() }), deleteSession: async () => undefined, accountStatus: status } as never,
    schedule: clock.setTimer, monotonicNow: clock.now, chance: roll,
  });
  await auth.load(); await flush();
  const token = session.sessionToken; let barredBefore = false;
  const check = (what: string) => {
    const barred = auth.getView().barred !== null;
    if (barred && !barredBefore) {
      log.push(`${at()} BARRED by ${what}`);
      if (Math.max(evidence, evidence403) < heard) wrong.push(`barred by moment ${evidence} although active of moment ${heard} was heard`);
      if (!w.everSuspended) wrong.push("barred and never suspended");
    }
    if (!barred && barredBefore) log.push(`${at()} open`);
    barredBefore = barred;
  };
  let current = 0; // a 403 of the present suspension has arrived
  const request = (d1 = Math.floor(roll() * 4000), d2 = Math.floor(roll() * 7000)) => {
    const count = auth.currentAsked(); const sent = at();
    later(d1, () => {
      const seq = ++w.seq; const denied = w.suspended;
      later(d2, () => {
        if (!denied) return;
        w.denied += 1; log.push(`${at()} 403 of ${sent} (count ${count} of ${auth.currentAsked()})`);
        if (seq > w.changed) current = seq;
        const older = evidence403; evidence403 = seq; auth.suspended(token, count);
        if (auth.getView().barred === null) evidence403 = older;
        check("403");
      });
    });
  };
  const connect = () => later(Math.floor(roll() * 500), () => {
    if (w.suspended) { auth.connectionRefused(token, false); return; }
    const seq = ++w.seq;
    later(Math.floor(roll() * 3000), () => { w.accepts += 1; log.push(`${at()} accepted`); heard = Math.max(heard, seq); auth.connectionAccepted(); });
  });
  const turn = (on: boolean) => { if (w.suspended === on) return; w.suspended = on; w.everSuspended ||= on; w.changed = ++w.seq; current = 0; log.push(`${at()} server ${on ? "suspends" : "lifts"}`); };
  const run = async (ms: number, by = 50) => { for (let gone = 0; gone < ms; gone += by) { clock.advance(by); await flush(1); check("answer"); } };
  return { w, auth, clock, token, wrong, log, request, connect, turn, run, current: () => current, delay: (ms: number | null) => { extra = ms; } };
}

test.each([[0, "no answer is lost"], [0.35, "a third of the questions is lost"]])("loss %d: random orders (%s)", async (loss) => {
  const bad: string[] = []; let bars = 0; let doubts = 0; let most = 0; let mostLog = "";
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const roll = dice(seed * 7919); const t = await world(roll, loss);
    const never = seed % 5 === 0;
    for (let n = 0; n < 14; n += 1) {
      const x = roll();
      if (x < 0.5) t.request(); else if (x < 0.62) t.connect(); else if (x < 0.8) { if (!never) t.turn(!t.w.suspended); } else if (x < 0.9) t.auth.onForeground(); else if (t.auth.getView().barred !== null) void t.auth.checkAccount();
      await t.run(Math.floor(roll() * 24) * 50, 50);
    }
    const before = t.w.questions; const lost = t.w.lost;
    await t.run(45_000, 250);
    if (t.current() > 0) doubts += 1;
    const barred = t.auth.getView().barred !== null; if (barred) bars += 1;
    if (t.w.suspended && t.current() > 0 && !barred && t.w.lost === lost && loss === 0) bad.push(`seed ${seed}: a 403 of the present suspension arrived, not barred\n${t.log.join("\n")}`);
    if (t.wrong.length > 0) bad.push(`seed ${seed}: ${t.wrong.join("; ")}\n${t.log.join("\n")}`);
    const ratio = t.w.questions / (1 + t.w.denied + t.w.accepts);
    if (ratio > most) { most = ratio; mostLog = `seed ${seed}: ${t.w.questions} questions (${t.w.questions - before} in the quiet end), ${t.w.denied} refusals, ${t.w.accepts} accepted`; }
  }
  console.log(`${SEEDS} orders, loss ${loss}: barred at the end ${bars}, with a present 403 ${doubts}, wrong ${bad.length}; most questions per event: ${mostLog}\n${bad.slice(0, 2).join("\n---\n")}`);
  expect(bad.length).toBe(0);
}, 120_000);

test("doubt with every question lost: three tries, then nothing runs; a later 403 starts anew", async () => {
  const t = await world(dice(3), 1);
  const old = t.auth.currentAsked(); t.auth.connectionAccepted();
  t.auth.suspended(t.token, old); await t.run(120_000, 250);
  const first = t.w.questions; t.auth.suspended(t.token, old); await t.run(120_000, 250);
  console.log("questions", first, t.w.questions, "timers left", t.clock.pendingTimers(), t.log.join("; "));
  expect(first).toBeLessThanOrEqual(3); expect(t.auth.getView().barred).toBeNull();
});
test("sign-out while a doubt waits: no question afterwards", async () => {
  const t = await world(dice(3), 1);
  const old = t.auth.currentAsked(); t.auth.connectionAccepted(); t.auth.suspended(t.token, old); await t.run(2_000, 50);
  const n = t.w.questions; const before = t.clock.pendingTimers(); await t.auth.signOut(); await flush();
  const after = t.clock.pendingTimers(); await t.run(60_000, 250);
  console.log("questions", n, t.w.questions, "timers before/after sign-out", before, after, "state", t.auth.getView().state.kind);
  expect(t.w.questions).toBe(n);
});
test("thirty old refusals at once: how many questions", async () => {
  const t = await world(dice(3), 0); t.delay(300);
  const old = t.auth.currentAsked(); t.auth.connectionAccepted();
  for (let n = 0; n < 30; n += 1) { t.auth.suspended(t.token, old); await t.run(50); }
  await t.run(30_000, 250); console.log("30 old refusals within 1.5 s:", t.w.questions, "questions");
  expect(t.w.questions).toBeLessThan(8);
});

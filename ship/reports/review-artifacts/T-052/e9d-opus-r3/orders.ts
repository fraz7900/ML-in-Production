// Review only, T-052 E9d: order.probe.test.ts of round 2, with two clocks that go their own way (sleep: the elapsed clock stands
// still; the date is set forward and back) and the new rules. Shared by four parts, so that four workers can take it.
// Rules: a deletion only after a tap for this sign-in that was not taken back; one at a time; "deleted" only after our 200; the
// doubt ends by a good answer only when that was asked 30 s after the last request was given up, and then it does end; nothing
// says "unknown" between two requests; `Not now` after our 401 ends the sign-in.
import { deletedText } from "../../projects/yaarian/apps/mobile/src/viewmodel/deletionTexts";
import { SESSION_ENDED_TEXT } from "../../projects/yaarian/apps/mobile/src/viewmodel/accountTexts";
import { AuthController } from "../../projects/yaarian/apps/mobile/src/session/authController";
import { ApiError } from "../../projects/yaarian/apps/mobile/src/api/errors";
import { SessionStore } from "../../projects/yaarian/apps/mobile/src/session/sessionStore";
import { memoryStorage, sessionOf } from "../../projects/yaarian/apps/mobile/test-support/storageFakes";
import { INSTALL_ID, KEY } from "./world";

const ERASE_BY = "2027-01-24T10:00:00.000Z";
const YEAR = 365 * 86_400_000;
const settle = async () => { for (let n = 0; n < 12; n += 1) await new Promise((resolve) => setImmediate(resolve)); };
function random(seed: number) { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
interface Out { kind: "delete" | "status" | "renew"; token: string; resolve: (value: any) => void; reject: (error: unknown) => void; open: boolean; askedAt: number; era: number }
const unauthorized = () => new ApiError("unauthorized", 401);

async function run(seed: number, steps: number) {
  const pick = random(seed);
  const timers = new Set<{ run: () => void; at: number }>();
  let clock = 0; let date = Date.UTC(2026, 11, 25);
  const outs: Out[] = []; const log: string[] = []; const problems: string[] = []; const seen: Record<string, number> = {};
  let wish: string | null = null; let good = 0; let accounts = 0;
  const dead = new Set<string>(); const deleted = new Set<string>();
  /** The test's own book-keeping of the last request that was given up, and of a 401 heard since the wish. */
  let gaveUpAt: number | null = null; let era = 0; let heard: string | null = null; let ending: Out | null = null; let mayEnd = false;
  const problem = (text: string) => void problems.push(`${text} (${log.slice(-8).join(" ")})`);
  const ask = (kind: Out["kind"]) => (token: string) => new Promise<any>((resolve, reject) => {
    if (kind === "delete") {
      if (wish !== token) problem("DELETE without a wish");
      if (auth.getView().deletion !== "sending") problem("asked, but not shown as sending");
    }
    outs.push({ kind, token, resolve, reject, open: true, askedAt: clock, era });
  });
  const store = new SessionStore(memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(sessionOf("A")) }) as never, () => INSTALL_ID);
  const names = ["B", "C", "D", "E", "F"] as const;
  const auth: AuthController = new AuthController(
    store,
    async () => { const session = sessionOf(names[accounts++ % names.length] as never); dead.delete(session.sessionToken); deleted.delete(session.sessionToken); return { ...session, ageAssurance: "declared" } as never; },
    () => new Date(date),
    { opened: () => undefined, ending: async () => undefined, suspend: () => undefined },
    {
      api: { renewSession: ask("renew"), deleteSession: async (token) => void dead.add(token), accountStatus: ask("status"), deleteAccount: ask("delete") },
      schedule: (fire, ms) => { const timer = { run: fire, at: clock + ms }; timers.add(timer); return () => void timers.delete(timer); },
      monotonicNow: () => clock,
    },
  );
  let before: string | null = null; let sendingSince: number | null = null;
  auth.subscribe(() => {
    const view = auth.getView(); const now = view.deletion;
    if (view.goodNews && view.error?.startsWith("Your account is deleted.") && good === 0) problem("deleted without a 200");
    if (now === "sending") sendingSince ??= clock; else sendingSince = null;
    if (now === before) return;
    if (now === "unknown") { gaveUpAt = clock; era += 1; seen.unknown = (seen.unknown ?? 0) + 1; }
    if (before === "unknown" && now === null && view.state.kind === "signedIn" && !mayEnd) {
      if (ending === null) problem("the doubt ended by itself");
      else if (ending.era !== era || ending.askedAt - gaveUpAt! < 30_000) problem(`the doubt ended by ${ending.kind} asked ${ending.askedAt - gaveUpAt!} ms after`);
      else seen["doubt ended"] = (seen["doubt ended"] ?? 0) + 1;
    }
    before = now;
  });
  const pass = async (ms: number) => {
    const end = clock + ms;
    for (;;) {
      const next = [...timers].filter(({ at }) => at <= end).sort((a, b) => a.at - b.at)[0];
      if (next === undefined) break;
      date += Math.max(0, next.at - clock); clock = Math.max(clock, next.at); timers.delete(next); next.run(); await settle();
    }
    date += end - clock; clock = end; await settle();
  };
  await auth.load(); await settle();
  const answer = async (out: Out) => {
    out.open = false; const over = dead.has(out.token); const lost = pick() < 0.3;
    if (out.kind === "delete") {
      const does = pick();
      if (does < 0.3 && (!over || deleted.has(out.token))) { dead.add(out.token); deleted.add(out.token); if (lost) { out.reject(new Error("net")); return "delete:done,lost"; } good += 1; out.resolve({ eraseBy: ERASE_BY }); return "delete:200"; }
      if (over && !deleted.has(out.token)) { out.reject(unauthorized()); return "delete:401"; }
      if (does < 0.8) { out.reject(new ApiError(does < 0.4 ? "rate_limited" as never : "internal", does < 0.4 ? 429 : 503)); return "delete:503/429"; }
      out.reject(new Error("net")); return "delete:lost";
    }
    if (lost) { out.reject(new Error("net")); return `${out.kind}:lost`; }
    // A 401 to a request that the app gave up 10 s after asking is not heard by anybody (a real fetch is broken off).
    if (over) { if (clock - out.askedAt < 10_000 && auth.token() === out.token && auth.getView().deletion !== null) heard = out.token; out.reject(unauthorized()); return `${out.kind}:401`; }
    const barred = out.kind === "status" && pick() < 0.25;
    if (!barred) ending = out;
    const had = auth.getView().deletion === "unknown" && auth.token() === out.token;
    if (out.kind === "renew") out.resolve({ expiresAt: new Date(date + YEAR).toISOString() }); else out.resolve(barred ? { status: "suspended", until: null, reason: "spam" } : { status: "active" });
    await settle(); ending = null;
    // Late enough, and for this doubt: a renewal always ends it (a status may be older than one that was heard).
    if (had && out.kind === "renew" && out.era === era && out.askedAt - gaveUpAt! >= 30_000 && auth.getView().deletion === "unknown" && !stale.has(out)) problem("the doubt never ends");
    return `${out.kind}:${barred ? "suspended" : "good"}`;
  };
  /** A renewal that the app itself has given up after 10 s says nothing any more. */
  const stale = { has: (out: Out) => clock - out.askedAt >= 10_000 };
  for (let step = 0; step < steps; step += 1) {
    const token = auth.token(); const { deletion } = auth.getView(); const open = outs.filter((one) => one.open);
    if (heard !== null && heard !== token) heard = null;
    const r = pick(); let did = "";
    if (r < 0.33 && open.length > 0) did = await answer(open[Math.floor(pick() * open.length)]!);
    else if (r < 0.43 && token !== null) { if (deletion !== "sending") wish = token; void auth.deleteAccount(); did = "tap"; }
    else if (r < 0.47) {
      if (deletion !== "sending") wish = null;
      const must = deletion === "unknown" && heard !== null && heard === token;
      mayEnd = true; auth.forgetDeletion(); mayEnd = false; did = "notnow";
      if (must) { seen["not now, refused"] = (seen["not now, refused"] ?? 0) + 1; if (auth.token() !== null) problem("`Not now` keeps a dead key"); }
      else if (deletion === "unknown" && auth.token() === null) problem("`Not now` ended a sign-in that nobody refused");
    }
    else if (r < 0.57) { void auth.checkAccount(); did = "check"; }
    else if (r < 0.65 && token !== null) { void auth.renewNow(token); did = "renewnow"; }
    else if (r < 0.71 && token !== null && dead.has(token)) { if (deletion !== null) heard = token; void auth.sessionRejected(token); did = "401"; }
    else if (r < 0.73 && token !== null && deletion !== "sending") { dead.add(token); did = "revoked"; }
    else if (r < 0.75 && token !== null) { auth.suspended(token); did = "403"; }
    else if (r < 0.76 && token !== null) { if (deletion !== "sending") wish = null; mayEnd = true; void auth.signOut(); mayEnd = false; did = "signout"; }
    else if (r < 0.80 && token === null) { wish = null; void auth.register({ handle: "second_one", declaredAdult: true, acceptedTerms: true } as never); did = "register"; }
    else if (r < 0.84) { auth.onForeground(); did = "front"; }
    else if (r < 0.88) { date += pick() < 0.5 ? 6 * 3_600_000 : 40_000; did = "sleep"; }
    else if (r < 0.90) { date += (pick() < 0.5 ? -1 : 1) * 3 * 86_400_000; did = "date set"; }
    else { await pass([3000, 11_000, 29_999, 31_000][Math.floor(pick() * 4)]!); did = "time"; }
    log.push(did); seen[did] = (seen[did] ?? 0) + 1; await settle();
    if (auth.token() === null) wish = null;
    if (sendingSince !== null && clock - sendingSince > 20_000) problem(`sending for ${clock - sendingSince} ms`);
    const { error, state } = auth.getView();
    if (state.kind === "signedOut" && error !== null && ![SESSION_ENDED_TEXT, deletedText(ERASE_BY)].includes(error)) seen[`text:${error.slice(0, 40)}`] = 1;
  }
  const at = outs.filter((one) => one.kind === "delete").length;
  await pass(120_000);
  const deletes = outs.filter((one) => one.kind === "delete").length;
  if (auth.getView().deletion === "sending") problem("still sending at rest");
  if (deletes - at > 1) problem(`${deletes - at} deletions by itself`);
  return { problems, seen, deletes };
}

export function part(number: number, of: number, runs: number) {
  it(`random orders, part ${number} of ${of}`, async () => {
    const total: Record<string, number> = {}; const bad: unknown[] = []; let deletes = 0;
    for (let seed = number; seed <= runs; seed += of) {
      const one = await run(seed, 70); deletes += one.deletes;
      for (const [name, count] of Object.entries(one.seen)) total[name] = (total[name] ?? 0) + count;
      if (one.problems.length > 0) bad.push({ seed, problems: one.problems.slice(0, 2) });
    }
    process.stdout.write(`NOTE orders ${number}: ${JSON.stringify({ deletes, bad: bad.length, first: bad.slice(0, 3), total })}\n`);
    expect(bad).toEqual([]);
  }, 300_000);
}

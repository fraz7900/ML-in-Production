// Review only, T-052 E9c: the real owner (controller, client, scope) in random orders over a small model of the server.
// Rules held at every step: a deletion request goes out only after a tap for this sign-in that was not taken back; one at a time;
// "deleted" only after our own 200; never stuck; no loop by itself.
import { SESSION_ENDED_TEXT } from "../../projects/yaarian/apps/mobile/src/viewmodel/accountTexts";
import { deletedText } from "../../projects/yaarian/apps/mobile/src/viewmodel/deletionTexts";
import { AuthController } from "../../projects/yaarian/apps/mobile/src/session/authController";
import { ApiError } from "../../projects/yaarian/apps/mobile/src/api/errors";
import { SessionStore } from "../../projects/yaarian/apps/mobile/src/session/sessionStore";
import { memoryStorage, sessionOf } from "../../projects/yaarian/apps/mobile/test-support/storageFakes";
import { INSTALL_ID, KEY } from "./world";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ setItemAsync: jest.fn(), getItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const note = (what: string, seen: unknown) => process.stdout.write(`NOTE ${what}: ${JSON.stringify(seen)}\n`);
const ERASE_BY = "2027-01-24T10:00:00.000Z";
const YEAR = 365 * 86_400_000;
const settle = async () => { for (let n = 0; n < 12; n += 1) await new Promise((resolve) => setImmediate(resolve)); };
function random(seed: number) { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

interface Out { kind: "delete" | "status" | "renew"; token: string; resolve: (value: any) => void; reject: (error: unknown) => void; open: boolean }
const unauthorized = () => new ApiError("unauthorized", 401);

async function run(seed: number, steps = 60) {
  const pick = random(seed);
  const timers = new Set<{ run: () => void; at: number }>();
  let clock = 0;
  const outs: Out[] = [];
  const log: string[] = [];
  const problems: string[] = [];
  /** The person's wish, by the test's own book-keeping: the sign-in for which "Delete for good" was tapped and not taken back. */
  let wish: string | null = null;
  const good = new Set<string>();
  let accounts = 0;
  const dead = new Set<string>(); // sign-ins that are over at the server
  const deleted = new Set<string>();
  const ask = (kind: Out["kind"]) => (token: string) => new Promise<any>((resolve, reject) => {
    if (kind === "delete") {
      if (wish !== token) problems.push(`DELETE without a wish (${log.slice(-6).join(" ")})`);
      if (outs.some((one) => one.open && one.kind === "delete" && one.token === token && auth.getView().deletion !== "sending")) problems.push("two out");
    }
    const out: Out = { kind, token, resolve, reject, open: true };
    outs.push(out);
  });
  const store = new SessionStore(memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(sessionOf("A")) }) as never, () => INSTALL_ID);
  const names = ["B", "C", "D", "E", "F"] as const;
  const auth: AuthController = new AuthController(
    store,
    async () => { const session = sessionOf(names[accounts++ % names.length] as never); dead.delete(session.sessionToken); deleted.delete(session.sessionToken); return { ...session, ageAssurance: "declared" } as never; },
    () => new Date(Date.UTC(2026, 11, 25) + clock),
    { opened: () => undefined, ending: async () => undefined, suspend: () => undefined },
    {
      api: { renewSession: ask("renew"), deleteSession: async (token) => void dead.add(token), accountStatus: ask("status"), deleteAccount: ask("delete") },
      schedule: (fire, ms) => { const timer = { run: fire, at: clock + ms }; timers.add(timer); return () => void timers.delete(timer); },
      monotonicNow: () => clock,
    },
  );
  let sendingSince: number | null = null;
  auth.subscribe(() => {
    const view = auth.getView();
    if (view.error?.startsWith("Your account is deleted.") && view.goodNews && good.size === 0) problems.push("deleted without a 200");
    if (view.deletion === "sending") sendingSince ??= clock; else sendingSince = null;
  });
  const pass = async (ms: number) => {
    const end = clock + ms;
    for (;;) {
      const next = [...timers].filter(({ at }) => at <= end).sort((a, b) => a.at - b.at)[0];
      if (next === undefined) break;
      clock = Math.max(clock, next.at); timers.delete(next); next.run(); await settle();
    }
    clock = end; await settle();
  };
  await auth.load(); await settle();
  const answer = (out: Out) => {
    out.open = false;
    const over = dead.has(out.token);
    const lost = pick() < 0.35;
    if (out.kind === "delete") {
      const does = pick();
      if (does < 0.45 && (!over || deleted.has(out.token))) { dead.add(out.token); deleted.add(out.token); if (lost) { out.reject(new Error("net")); return "delete:done,lost"; } good.add(out.token); out.resolve({ eraseBy: ERASE_BY }); return "delete:200"; }
      if (over && !deleted.has(out.token)) { out.reject(unauthorized()); return "delete:401"; }
      if (does < 0.8) { out.reject(new ApiError("internal", 503)); return "delete:503"; }
      out.reject(new Error("net")); return "delete:lost";
    }
    if (lost) { out.reject(new Error("net")); return `${out.kind}:lost`; }
    if (over) { out.reject(unauthorized()); return `${out.kind}:401`; }
    if (out.kind === "renew") { out.resolve({ expiresAt: new Date(Date.UTC(2026, 11, 25) + clock + YEAR).toISOString() }); return "renew:ok"; }
    const barred = pick() < 0.25; out.resolve(barred ? { status: "suspended", until: null, reason: "spam" } : { status: "active" }); return `status:${barred ? "suspended" : "active"}`;
  };
  const seen: Record<string, number> = {};
  for (let step = 0; step < steps; step += 1) {
    const token = auth.token(); const { deletion } = auth.getView();
    const open = outs.filter((one) => one.open);
    const r = pick(); let did = "";
    if (r < 0.35 && open.length > 0) did = answer(open[Math.floor(pick() * open.length)]!);
    else if (r < 0.47 && token !== null) { if (deletion !== "sending") wish = token; void auth.deleteAccount(); did = "tap"; }
    else if (r < 0.55) { if (deletion !== "sending") wish = null; auth.forgetDeletion(); did = "notnow"; }
    else if (r < 0.63) { void auth.checkAccount(); did = "check"; }
    else if (r < 0.69 && token !== null) { void auth.renewNow(token); did = "renewnow"; }
    else if (r < 0.79 && token !== null && dead.has(token)) { void auth.sessionRejected(token); did = "401"; }
    else if (r < 0.82 && token !== null && deletion !== "sending") { dead.add(token); did = "revoked"; }
    else if (r < 0.85 && token !== null) { auth.suspended(token); did = "403"; }
    else if (r < 0.87 && token !== null) { if (deletion !== "sending") wish = null; void auth.signOut(); did = "signout"; }
    else if (r < 0.92 && token === null) { wish = null; void auth.register({ handle: "second_one", declaredAdult: true, acceptedTerms: true } as never); did = "register"; }
    else if (r < 0.95) { auth.onForeground(); did = "front"; }
    else { await pass(pick() < 0.5 ? 3000 : 11_000); did = "time"; }
    log.push(did); seen[did] = (seen[did] ?? 0) + 1;
    await settle();
    if (auth.token() === null) wish = null;
    if (sendingSince !== null && clock - sendingSince > 20_000) problems.push(`sending for ${clock - sendingSince} ms`);
    const view = auth.getView();
    if (view.state.kind === "signedOut" && view.error !== null && ![SESSION_ENDED_TEXT, deletedText(ERASE_BY)].includes(view.error) && !/couldn't|could not|network|reach|sure/i.test(view.error)) seen[`text:${view.error}`] = 1;
  }
  // Left alone, everything answers nothing: no request of its own beyond the timers, and it ends.
  const at = outs.filter((one) => one.kind === "delete").length;
  await pass(120_000);
  const alone = outs.filter((one) => one.kind === "delete").length - at;
  if (auth.getView().deletion === "sending") problems.push("still sending at rest");
  if (alone > 1) problems.push(`${alone} deletions by itself`);
  const running = outs.filter((one) => one.kind === "delete").length;
  return { problems, log, seen, deletes: running };
}

it("random orders of the controller", async () => {
  const total: Record<string, number> = {}; const bad: unknown[] = []; let deletes = 0;
  for (let seed = 1; seed <= 3000; seed += 1) {
    const one = await run(seed);
    deletes += one.deletes;
    for (const [name, count] of Object.entries(one.seen)) total[name] = (total[name] ?? 0) + count;
    if (one.problems.length > 0) bad.push({ seed, problems: one.problems.slice(0, 2) });
  }
  note("orders", { total, deletes, bad: bad.length, first: bad.slice(0, 5) });
  expect(bad).toEqual([]);
}, 600_000);

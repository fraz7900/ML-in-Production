// Review only, S2a3: the real AuthController against a model, with random orders of question, answer, failure, 403,
// return to the app and change of account. The server handles questions in the order in which they are sent.
import { ApiError } from "../../projects/yaarian/apps/mobile/src/api/errors";
import { AuthController } from "../../projects/yaarian/apps/mobile/src/session/authController";
import { SessionStore } from "../../projects/yaarian/apps/mobile/src/session/sessionStore";
import { FRIEND, INSTALL_ID, deferred, flush, sessionOf } from "./world";
import { memoryStorage } from "../../projects/yaarian/apps/mobile/test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

const KEY = "yaarian.session";
type Kind = "active" | "suspended" | "fail";
interface Question { id: number; token: string; wait: ReturnType<typeof deferred<any>>; kind: Kind }

function randomFrom(start: number) {
  let seed = start;
  return (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
}

async function run(start: number, steps: number) {
  const random = randomFrom(start);
  const store = new SessionStore(memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(sessionOf("A")) }), () => INSTALL_ID);
  const open: Question[] = [];
  let sent = 0;
  let suspendedNow = false;
  const shut: boolean[] = [];
  const create = store.getOrCreateInstallId.bind(store);
  store.getOrCreateInstallId = async () => { try { return await create(); } catch (error) { console.log("install id:", String(error), (error as Error).stack?.slice(0, 600)); throw error; } };
  const api = {
    renewSession: () => new Promise<never>(() => undefined),
    deleteSession: () => Promise.resolve(),
    accountStatus: (token: string) => {
      const wait = deferred<any>();
      open.push({ id: (sent += 1), token, wait, kind: random(3) === 0 ? "fail" : suspendedNow ? "suspended" : "active" });
      return wait.promise;
    },
  };
  let account = 0;
  const register = async () => ({ accountId: FRIEND, handle: "calm_fox", sessionToken: `yr1_${String((account += 1)).padStart(43, "x")}`, expiresAt: "2099-01-01T00:00:00.000Z" });
  const auth = new AuthController(store, register as never, () => new Date("2026-12-25T00:00:00.000Z"), {
    opened: () => undefined, ending: async () => undefined, suspend: (on) => void shut.push(on),
  }, { api: api as never, schedule: () => () => undefined, monotonicNow: () => 0 });
  await auth.load();
  // What the server said last to THIS account, in the order in which it said it: its number, or a 403 between two numbers.
  let newest = { at: 0, suspended: false };
  let token = auth.token();
  const trace: string[] = [];
  const seen = { opened: 0, barred: 0, lateIgnored: 0, accounts: 0 };
  for (let step = 0; step < steps; step += 1) {
    const what = random(8);
    if (what === 0) { suspendedNow = !suspendedNow; trace.push(`server ${suspendedNow}`); }
    else if (what === 1) { void auth.checkAccount(); trace.push(`ask ${sent}`); }
    else if (what === 2) { auth.onForeground(); trace.push(`front ${sent}`); }
    else if (what === 3 && suspendedNow && auth.getView().barred === null && auth.token() !== null) {
      // While barred nothing else is sent, so a 403 comes only to an open app.
      newest = { at: sent + 0.5, suspended: true };
      auth.suspended(auth.token()!);
      trace.push(`403, asks ${sent}`);
    } else if (what === 4 && random(6) === 0) {
      await auth.signOut();
      await auth.register({ handle: "calm_fox", declaredAdult: true, acceptedTerms: true });
      token = auth.token();
      newest = { at: sent, suspended: false };
      seen.accounts += 1;
      trace.push("another account");
    } else if (open.length > 0) {
      const [question] = open.splice(random(open.length), 1);
      const { id, kind, wait } = question!;
      if (kind === "fail") wait.reject(new ApiError("network", null as never));
      else wait.resolve(kind === "active" ? { status: "active" } : { status: "suspended", until: null, reason: "spam" });
      if (question!.token === token && kind !== "fail") {
        if (id > newest.at) newest = { at: id, suspended: kind === "suspended" };
        else seen.lateIgnored += 1;
      }
      trace.push(`answer ${id} ${kind}`);
    }
    await flush();
    if (auth.token() === null) return { seen, bad: `signed out: ${JSON.stringify(auth.getView())} ${trace.join(", ")}`, sent };
    const barred = auth.getView().barred !== null;
    if (barred) seen.barred += 1; else seen.opened += 1;
    if (barred !== newest.suspended) return { seen, bad: `step ${step}: barred ${barred}, newest ${JSON.stringify(newest)}; ${trace.slice(-14).join(", ")}`, sent };
    if (shut.length > 0 && shut[shut.length - 1] !== barred && token === null) return { seen, bad: "scope and view differ", sent };
  }
  return { seen, bad: null, sent };
}

it("open exactly when the newest answer heard says so, in any order", async () => {
  const total = { opened: 0, barred: 0, lateIgnored: 0, accounts: 0, sent: 0 };
  for (let start = 1; start <= 150; start += 1) {
    const { seen, bad, sent } = await run(start * 7919, 80);
    expect([start, bad]).toEqual([start, null]);
    total.opened += seen.opened; total.barred += seen.barred; total.lateIgnored += seen.lateIgnored; total.accounts += seen.accounts; total.sent += sent;
  }
  console.log("order:", total);
  expect([total.opened > 500, total.barred > 500, total.lateIgnored > 50, total.accounts > 20]).toEqual([true, true, true, true]);
});

it("no question asks another by itself: failures and answers, twenty of each", async () => {
  let asked = 0;
  let next: () => Promise<any> = async () => { throw new Error("offline"); };
  const store = new SessionStore(memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(sessionOf("A")) }), () => INSTALL_ID);
  const auth = new AuthController(store, (() => undefined) as never, undefined, undefined, {
    api: { renewSession: () => new Promise<never>(() => undefined), deleteSession: async () => undefined, accountStatus: () => { asked += 1; return next(); } } as never,
    schedule: () => () => undefined,
  });
  await auth.load();
  auth.suspended(auth.token()!);
  await flush();
  for (let n = 0; n < 20; n += 1) { if (n === 10) next = async () => ({ status: "suspended", until: null, reason: "spam" }); await auth.checkAccount(); await flush(); }
  expect(asked).toBe(21);
});

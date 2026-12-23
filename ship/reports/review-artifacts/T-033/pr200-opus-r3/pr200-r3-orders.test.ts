/** PR #200 round 3 (Opus): random orders of load, retry, sign-in, renewal, sign-out and held or failing storage. Real store, scope, client. */
import { ApiClient } from "../src/api/client";
import { AuthController, type SessionApi } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { ScopeOwner } from "../src/sync/sessionScope";
import { INSTALL_ID, jsonResponse } from "../test-support/fixtures";
import { BASE, Clock, DAY, HOUR, iso, KEY } from "../test-support/pr200";
import { REGISTER_FORM } from "../test-support/scopeHarness";
import { deferred, sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

/** tap: buttons shown, plus a second tap on the storage-error screen before it redraws (load twice, or load then "Sign in again").
 * stale: any button of the previous render, so also registering twice or "Try again" after "Sign in again". free: any call in any state. */
type Mode = "tap" | "stale" | "free";
const RUNS = Number(process.env.RUNS ?? 6000);
const STEPS = 28;
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWX";

function prng(seed: number): () => number {
  let a = seed * 7919 + 13;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const ticks = async (n: number) => {
  for (let i = 0; i < n; i += 1) await Promise.resolve();
};
const seen: Record<string, number> = {};
const hit = (name: string) => void (seen[name] = (seen[name] ?? 0) + 1);

interface Op { label: string; go: () => void; fail: () => void }
interface Net { method: string; token: string; init: RequestInit; answer: (r: Response) => void; fail: () => void; done: boolean; aborted: boolean }

async function run(seed: number, mode: Mode, clockJumps: boolean): Promise<string[]> {
  const rnd = prng(seed);
  const pick = <T,>(items: readonly T[]): T => items[Math.floor(rnd() * items.length)]!;
  const bad: string[] = [];
  const trace: string[] = [];
  const say = (text: string) => void trace.push(text);
  const clock = new Clock();
  const data = new Map<string, string>([["yaarian.installId", INSTALL_ID]]);
  let healthy = false;
  let ops: Op[] = [];
  const op = <T,>(label: string, effect: () => T): Promise<T> => {
    if (healthy) return Promise.resolve().then(effect);
    const d = deferred<T>();
    ops.push({ label, go: () => d.resolve(effect()), fail: () => d.reject(new Error("storage")) });
    return d.promise;
  };
  const storage = {
    getItem: (key: string) => op(`get ${key}`, () => data.get(key) ?? null),
    setItem: (key: string, value: string) => op(`set ${key}`, () => void data.set(key, value)),
    deleteItem: (key: string) => op(`delete ${key}`, () => void data.delete(key)),
  };
  const valid = new Set<string>();
  const ended = new Set<string>(); // the person ended it
  const saved = new Set<string>(); // it was on disk once
  let latest: string | null = null;
  if (rnd() < 0.85) {
    const a = { ...sessionOf("A"), expiresAt: iso(BASE + pick([-5, 1, 25, 40]) * DAY) };
    data.set(KEY, JSON.stringify(a));
    valid.add(a.sessionToken);
    saved.add(a.sessionToken);
    latest = a.sessionToken;
  }
  let net: Net[] = [];
  let lastRenewReal = new Map<string, number>();
  const deletes = new Map<string, number>();
  const fetchImpl = ((_url: string, init: RequestInit) => {
    const token = (init.headers as Record<string, string>).Authorization!.slice("Bearer ".length);
    const d = deferred<Response>();
    const method = init.method!;
    const item: Net = { method, token, init, answer: d.resolve, fail: () => d.reject(new TypeError("offline")), done: false, aborted: false };
    if (method === "POST") {
      hit("renewal");
      if (ended.has(token)) bad.push("renewal sent for an ended session");
      if (net.some((n) => n.method === "POST" && n.token === token && !n.done && !n.aborted)) bad.push("two renewals at once");
      const last = lastRenewReal.get(token);
      if (!clockJumps && last !== undefined && clock.nowMs - last < HOUR) bad.push("two renewals in an hour");
      lastRenewReal = new Map([...lastRenewReal, [token, clock.nowMs]]);
    } else {
      deletes.set(token, (deletes.get(token) ?? 0) + 1);
      if (deletes.get(token)! > 1) bad.push("two DELETEs");
      if (!ended.has(token)) bad.push("DELETE for a session the person did not end");
    }
    const deaf = rnd() < 0.5;
    init.signal!.addEventListener("abort", () => {
      item.aborted = true;
      if (!deaf) item.fail();
    });
    net.push(item);
    return d.promise;
  }) as unknown as typeof fetch;
  let controller: AuthController | null = null;
  const rejected = (token: string) => void controller?.sessionRejected(token);
  const client = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => controller?.token() ?? null, onUnauthorized: rejected, fetchImpl });
  const owner = new ScopeOwner(client, rejected, clock.schedule);
  const api: SessionApi = {
    renewSession: (token, signal) => client.forSession(token, { onUnauthorized: rejected }).renewSession(signal),
    deleteSession: (token, signal) => client.forSession(token, { onUnauthorized: () => undefined }).deleteSession(signal),
  };
  const store = new SessionStore(storage, () => INSTALL_ID);
  let next = 1;
  let registering: (() => void)[] = [];
  const register = () => {
    const s = sessionOf(LETTERS[next++ % LETTERS.length]!);
    const d = deferred<never>();
    registering.push(() => {
      valid.add(s.sessionToken);
      latest = s.sessionToken;
      d.resolve({ ...s, ageAssurance: "declared" } as never);
    });
    return d.promise;
  };
  const make = () => new AuthController(store, register, clock.now, owner, { api, schedule: clock.schedule });
  const auth = (controller = make());
  auth.subscribe(() => {
    const token = auth.token();
    if (token !== null && ended.has(token)) bad.push("an ended session is shown as signed in");
    if (token !== null && owner.current() === null) bad.push("signed in without a scope");
  });
  const endAll = () => {
    const token = auth.token();
    if (token !== null) ended.add(token);
    else {
      // "Sign in again": whatever is stored now goes, by the person's choice.
      for (const t of saved) ended.add(t);
    }
  };
  const tap: Record<string, () => void> = {
    load: () => void auth.load(),
    signOut: () => {
      if (auth.getView().state.kind !== "signingOut") endAll();
      void auth.signOut();
    },
    retry: () => void auth.retrySignOut(),
    register: () => void auth.register(REGISTER_FORM),
    foreground: () => auth.onForeground(),
  };
  const shown = (): string[] => {
    const { state, busy } = auth.getView();
    if (state.kind === "storageError") return ["load", "signOut"];
    if (state.kind === "signingOut") return state.failed ? ["retry"] : [];
    if (state.kind === "signedOut") return busy ? [] : ["register"];
    if (state.kind === "signedIn") return ["signOut"];
    return [];
  };
  const noteSaved = () => {
    const raw = data.get(KEY);
    if (raw !== undefined) saved.add((JSON.parse(raw) as { sessionToken: string }).sessionToken);
  };
  const reply = (n: Net) => {
    n.done = true;
    const ok = valid.has(n.token);
    const roll = rnd();
    const slow = rnd() < 0.2;
    const respond = (status: number, body: unknown) => {
      const r = body === null ? new Response(null, { status }) : jsonResponse(body, status);
      if (slow && body !== null) {
        const text = r.text.bind(r);
        const gate = deferred();
        (r as { text: () => Promise<string> }).text = async () => (await gate.promise, text());
        net.push({ ...n, method: "BODY", done: false, answer: () => gate.resolve(), fail: () => gate.resolve() });
      }
      n.answer(r);
    };
    if (n.method === "BODY") return n.answer(null as never);
    if (roll < 0.15) return n.fail();
    if (roll < 0.3) return respond(pick([429, 500, 503]), { error: "internal" });
    if (!ok) return respond(401, { error: "unauthorized" });
    if (n.method === "POST") return respond(200, { expiresAt: iso(clock.nowMs + 30 * DAY) });
    valid.delete(n.token);
    if (roll < 0.45) return n.fail(); // done on the server, the reply is lost
    return respond(204, null);
  };
  let before: string[] = [];
  tap.load!();
  for (let step = 0; step < STEPS; step += 1) {
    await ticks(pick([0, 1, 2, 3, 5, 8, 60]));
    noteSaved();
    const now = shown();
    const roll = rnd();
    if (roll < 0.42 && ops.length > 0) {
      const o = pick(ops);
      ops = ops.filter((x) => x !== o);
      const fail = rnd() < 0.2;
      say(`${fail ? "FAIL" : "ok"} ${o.label}`);
      if (fail) o.fail();
      else o.go();
      noteSaved();
    } else if (roll < 0.6 && net.some((n) => !n.done)) {
      const n = pick(net.filter((x) => !x.done));
      say(`reply ${n.method}`);
      reply(n);
    } else if (roll < 0.65 && registering.length > 0) {
      say("registered");
      registering.shift()!();
    } else if (roll < 0.85) {
      const kindNow = auth.getView().state.kind;
      const second = kindNow === "loading" ? before.filter((b) => b !== "register") : [];
      const all = mode === "free" ? ["load", "signOut", "retry", "register"] : [...now, ...now, ...(mode === "stale" ? before : second)];
      if (all.length > 0) {
        const name = pick(all);
        const kind = auth.getView().state.kind;
        if (mode === "free" && name === "load" && kind !== "storageError" && kind !== "loading") continue;
        say(`${name} in ${kind}`);
        hit(`${name} in ${kind}`);
        if (mode === "free" && name === "register" && kind !== "signedOut" && kind !== "loading") continue;
        tap[name]!();
      }
    } else if (roll < 0.93) {
      const ms = pick([1_000, 5_000, 10_000, HOUR]);
      say(`+${ms}`);
      clock.advance(ms);
      if (clockJumps && rnd() < 0.4) clock.nowMs += pick([-1, 1]) * pick([1_000, 2 * HOUR, 400 * DAY]);
    } else {
      tap.foreground!();
    }
    before = now;
  }
  // Everything held is let go; storage works again; the person taps on until the app rests.
  healthy = true;
  for (let round = 0; round < 12; round += 1) {
    while (ops.length > 0) {
      const o = ops.shift()!;
      o.go();
      await ticks(60);
      noteSaved();
    }
    while (registering.length > 0) registering.shift()!();
    for (const n of net.filter((x) => !x.done)) {
      if (rnd() < 0.5) reply(n);
      await ticks(60);
    }
    clock.advance(10_000);
    await ticks(200);
    noteSaved();
    const { state } = auth.getView();
    if (state.kind === "storageError") tap.load!();
    if (state.kind === "signingOut" && state.failed) tap.retry!();
    await ticks(200);
  }
  await auth.settled();
  await ticks(60);
  noteSaved();
  const { state, saveStatus, notice } = auth.getView();
  hit(`end ${state.kind}`);
  if (state.kind !== "signedIn" && state.kind !== "signedOut") bad.push(`stuck in ${JSON.stringify(state)}`);
  const raw = data.get(KEY);
  const disk = raw === undefined ? null : (JSON.parse(raw) as { sessionToken: string }).sessionToken;
  if (disk !== null && ended.has(disk)) bad.push("an ended session is still on disk");
  if (latest !== null && saved.has(latest) && valid.has(latest) && !ended.has(latest)) {
    hit("valid session kept");
    if (auth.token() !== latest) bad.push("LOST: valid saved session is not shown");
    if (disk !== latest) bad.push("LOST: valid saved session is not on disk");
  }
  if (state.kind === "signedIn") {
    if (saveStatus === "saved" && disk !== state.session.sessionToken) bad.push("says saved, but is not");
    if (saveStatus === "failed" && disk === state.session.sessionToken) bad.push("WARN: says failed, but is saved");
    if (saveStatus === "saved" && notice !== null) bad.push("saved with a notice");
  }
  const restart = new AuthController(new SessionStore(storage, () => INSTALL_ID), register, clock.now, undefined, {});
  await restart.load();
  if (disk !== null && restart.token() !== disk) bad.push("restart does not restore the stored session");
  if (restart.token() !== null && ended.has(restart.token()!)) bad.push("restart restores an ended session");
  return bad.length === 0 ? [] : [...new Set(bad)].map((b) => `${b} [seed ${seed}] ${trace.join(" | ")}`);
}

const unhandled: unknown[] = [];
beforeAll(() => void process.on("unhandledRejection", (e) => unhandled.push(e)));

it.each([
  ["tap", false],
  ["tap", true],
  ["stale", false],
  ["free", false],
] as const)("orders: %s actions, clock jumps %s", async (mode, jumps) => {
  const failures: string[] = [];
  for (let seed = 1; seed <= RUNS; seed += 1) failures.push(...(await run(seed, mode, jumps)));
  const kinds: Record<string, number> = {};
  for (const f of failures) kinds[f.split(" [seed")[0]!] = (kinds[f.split(" [seed")[0]!] ?? 0) + 1;
  const samples = Object.keys(kinds).map((k) => failures.filter((f) => f.startsWith(k)).sort((a, b) => a.length - b.length)[0]);
  process.stdout.write(`${mode}/${jumps} runs ${RUNS} ${JSON.stringify(kinds)}\n${samples.join("\n")}\n`);
  if (mode === "free") process.stdout.write(`${JSON.stringify(seen)}\n`);
  expect(unhandled).toEqual([]);
  expect(kinds).toEqual({});
}, 120_000);

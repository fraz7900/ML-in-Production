// Review of T-041 S7 P6b3: the real factory (both runtimes, both joiners, the meeting, the call controller) against a stand-in
// server that keeps the server's rules (one live call a person, one open request a person, held during a call, the sweep
// after a yes, 30 s to be joined), in random orders. After part 1's driver, which has the asked side only.
import { ApiError } from "../../../projects/yaarian/apps/mobile/src/api/errors";
import { createPracticeCallApi, type CallApi } from "../../../projects/yaarian/apps/mobile/src/calls/callApi";
import { CallController } from "../../../projects/yaarian/apps/mobile/src/calls/CallController";
import type { CallRuntime } from "../../../projects/yaarian/apps/mobile/src/calls/callRuntime";
import { EventBus, type BusEvent } from "../../../projects/yaarian/apps/mobile/src/events/bus";
import { practiceRuntimeFor } from "../../../projects/yaarian/apps/mobile/src/practice/practiceScope";
import { SessionScope } from "../../../projects/yaarian/apps/mobile/src/sync/sessionScope";
import { overlayShown } from "../../../projects/yaarian/apps/mobile/src/viewmodel/callUi";
import { createAsking } from "../../../projects/yaarian/apps/mobile/src/viewmodel/practiceAsk";
import { createPracticeCard } from "../../../projects/yaarian/apps/mobile/src/viewmodel/practiceCard";
import { CONNECTED_STATE, FakeApi, FakeClock, FakeMedia, incoming, ringing } from "../../../projects/yaarian/apps/mobile/test-support/callFakes";
import { ME } from "../../../projects/yaarian/apps/mobile/test-support/fixtures";

const mockKeys = { n: 0 };
jest.mock("../../../projects/yaarian/apps/mobile/src/calls/rollout", () =>
  Object.defineProperty({ ...jest.requireActual<object>("../../../projects/yaarian/apps/mobile/src/calls/rollout") }, "PRACTICE_SCREENS_ENABLED", { get: () => true }),
);
jest.mock("expo-crypto", () => ({ randomUUID: () => `11111111-1111-4111-8111-${String((mockKeys.n += 1)).padStart(12, "0")}` }));
jest.mock("expo-secure-store", () => ({}));

const RUNS = Number(process.env.RUNS ?? 1500);
const FIRST = Number(process.env.SEED ?? 1);
const flush = async () => { for (let i = 0; i < 24; i += 1) await Promise.resolve(); };
const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const people = ["1", "2", "3"].map((n) => `acct_${n.repeat(22)}`);
const seen: Record<string, number> = {};
const count = (what: string) => (seen[what] = (seen[what] ?? 0) + 1);

type Req = { id: string; from: string; to: string; status: string; callId?: string; createdAt: string; key?: string; held?: boolean };
type SCall = { id: string; req: Req; state: string; at: number };

async function run(seed: number): Promise<string[]> {
  const rand = rng(seed);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(rand() * items.length)]!;
  const bad: string[] = [];
  const clock = new FakeClock();
  const bus = new EventBus();
  const media = new FakeMedia([]);
  const flaky = rand() < 0.6 ? 0.2 : 0;
  /** How soon a text is closed; how long the server really keeps a request (its length says 60 s). */
  const closes = pick([0.08, 0.004, 0.001]);
  const life = pick([60_000, 60_000, 95_000]);
  const heardAt = new Map<string, number>();
  let deaf = false;
  const sleeps: [number, number][] = [];
  const slept = (at: number) => sleeps.some(([from, to]) => from <= at + 35_000 && to >= at - 1_000);
  const reqs = new Map<string, Req>();
  const calls = new Map<string, SCall>();
  const friends = new Map<string, string>();
  const yeses = new Set<string>();
  const gaveUp = new Set<string>();
  const ends = new Map<string, { open: number; ok: number; total: number }>();
  const connected = new Set<string>();
  const hungUp = new Set<string>();
  const profileReads = new Map<string, number>();
  const known = new Set<string>();
  const underOther = new Set<string>();
  let phase: "run" | "finish" | "closed" = "run";
  let quiet = false;
  let asks = 0;
  let n = 0;
  let ownNow = "ready";
  const nextId = (kind: string) => `${kind}_${String((n += 1)).padStart(22, "0")}`;
  const T0 = clock.now();
  const trace = (what: string) => { if (process.env.TRACE) process.stdout.write(`${((clock.now() - T0) / 1000).toFixed(2)} ${what}\n`); };
  const later = (ms: number, act: () => void) => void clock.setTimer(act, ms);
  const publish = (event: object) => deaf ? undefined : later(rand() * 1500, () => {
    if (phase === "closed" || (!quiet && flaky > 0 && rand() < 0.2)) return trace(`LOST ${JSON.stringify((event as { request?: { id: string; status: string } }).request ?? event).slice(0, 400)}`);
    const request = (event as { request?: { id: string } }).request;
    if (request !== undefined) { known.add(request.id); if (!heardAt.has(request.id)) heardAt.set(request.id, clock.now()); wordAt.set(request.id, clock.now()); }
    bus.publish({ v: 1, eventId: "e", ...event } as unknown as BusEvent);
  });
  const viewReq = (r: Req) => ({ kind: "practice", requester: r.from, recipient: r.to, language: "ur", promptId: "practice_short",
    expiresAt: new Date(Date.parse(r.createdAt) + 60_000).toISOString(), id: r.id, status: r.status, createdAt: r.createdAt,
    ...(r.status === "accepted" ? { callId: r.callId } : {}) });
  const tellReq = (r: Req) => (r.to === ME && r.held ? undefined : publish({ type: "talk.request.updated", request: viewReq(r) }));
  const viewCall = (c: SCall) => ({ id: c.id, kind: "practice", requestId: c.req.id, caller: c.req.from, callee: c.req.to, language: "ur",
    state: c.state, createdAt: c.req.createdAt, endsAt: new Date(clock.now() + 1.8e6).toISOString(),
    ...(c.state === "accepted" && c.req.to === ME ? { acceptedByThisSession: true } : {}) });
  /** I am in a call as the server sees it. */
  const live = () => [...calls.values()].some((c) => c.state === "accepted") || [...friends.values()].includes("accepted");
  const why = new Map<string, string>();
  const sweep = () => { for (const r of reqs.values()) if (r.status === "pending") { r.status = "closed"; why.set(r.id, "a taken yes"); tellReq(r); } };
  const endCall = (c: SCall) => {
    if (c.state === "ended") return;
    c.state = "ended";
    publish({ type: "call.ended", callId: c.id, reason: "ended" });
  };
  const makeCall = (r: Req): SCall => {
    r.status = "accepted";
    r.callId = nextId("call");
    const c: SCall = { id: r.callId, req: r, state: "accepted", at: clock.now() };
    calls.set(c.id, c);
    tellReq(r);
    sweep();
    later(30_000, () => (connected.has(c.id) ? undefined : endCall(c)));
    return c;
  };
  const fail = (code: string, status: number): never => { throw new ApiError(code as never, status); };

  /** Runs `act` on the server after a delay; the reply may be lost, before or after it was done. */
  const ask = <T>(op: string, act: () => T, signal?: AbortSignal): Promise<T> => {
    if (phase === "closed") bad.push(`${op} after close`);
    if (phase === "finish" && !["end", "cancel", "one", "list", "decline friend", "end friend"].includes(op)) bad.push(`${op} after sign-out began`);
    return new Promise<T>((resolve, reject) => {
      const lost = !quiet && rand() < flaky ? pick(["before", "after", "503", "hang"]) : "no";
      signal?.addEventListener("abort", () => reject(new ApiError("network", 0)));
      later(rand() < 0.1 ? 4000 * rand() : 300 * rand(), () => {
        if (lost === "hang") return later(9_000, () => reject(new ApiError("network", 0)));
        if (lost === "before") return reject(new ApiError("network", 0));
        let out: T;
        try { out = act(); } catch (error) { return reject(error); }
        later(300 * rand(), () => (lost === "after" ? reject(new ApiError("network", 0)) : lost === "503" ? reject(new ApiError("internal", 503)) : resolve(out)));
      });
    });
  };

  const declines = new Map<string, number>();
  const send = (request: { method: string; path: string; body?: Record<string, string>; response: { parse(v: unknown): unknown }; signal?: AbortSignal }): Promise<unknown> => {
    const { method, path, body, response, signal } = request;
    const reply = <T>(op: string, act: () => T) => ask(op, () => {
      const out = act();
      try { return response.parse(out); } catch { bad.push(`the stand-in server broke the contract at ${op}`); throw new ApiError("invalid_response", 200); }
    }, signal);
    const id = path.split("/")[3] ?? "";
    if (process.env.TRACE && path !== "/v1/me/practice") process.stdout.write(`${((clock.now() - T0) / 1000).toFixed(2)} send ${method} ${path} ${body?.action ?? ""} quiet=${quiet}\n`);
    if (path === "/v1/me/practice") return reply("own", () => ({ state: ownNow }));
    if (path === "/v1/talk-requests" && method === "GET") {
      return told(() => reply("list", () => ({ items: [...reqs.values()].filter((r) => !(r.to === ME && r.held)
        && (r.status === "pending" || (r.status === "accepted" && calls.get(r.callId!)!.state === "accepted"))).map((r) => (known.add(r.id), viewReq(r))) })));
    }
    if (path === "/v1/talk-requests") {
      count("create");
      return reply("create", () => {
        const { to, idempotencyKey: key } = body!;
        const mine = [...reqs.values()].find((r) => r.key === key);
        if (mine !== undefined) return viewReq(mine);
        if (ownNow !== "ready") return fail(ownNow, 409);
        if (rand() < 0.05) return fail("not_available", 409);
        const crossing = [...reqs.values()].some((r) => r.status === "pending" && (r.from === ME || r.from === to));
        if (live() || crossing) return fail("conflict", 409);
        const r: Req = { id: nextId("treq"), from: ME, to: to!, status: "pending", createdAt: new Date(clock.now()).toISOString(), key: key! };
        reqs.set(r.id, r);
        later(60_000, () => { if (r.status === "pending") { r.status = "closed"; tellReq(r); } });
        const what = rand();
        if (what < 0.65) later(rand() < 0.5 ? 2_000 * rand() : 25_000 * rand(), () => { if (r.status === "pending" && !live()) { count("mine accepted"); makeCall(r); } });
        else if (what < 0.8) later(20_000 * rand(), () => { if (r.status === "pending") { r.status = "closed"; tellReq(r); } });
        return viewReq(r);
      });
    }
    if (path.startsWith("/v1/talk-requests/")) {
      if (method === "GET") {
        const theirs = reqs.get(id)!.to === ME;
        if (theirs) {
          count("card reads");
          readsOut.set(id, (readsOut.get(id) ?? 0) + 1);
          readsOf.set(id, (readsOf.get(id) ?? 0) + 1);
          if (readsOut.get(id)! > 1) { count("two reads of one request at once"); if (!yeses.has(id) && !refusedByMe.has(id)) bad.push("two card reads at once"); }
          if (!yeses.has(id) && !refusedByMe.has(id) && overlay()) bad.push("a card read under a call");
          if (readsOf.get(id)! > 25) bad.push("over 25 reads of one request");
        }
        const sent = told(() => reply("one", () => viewReq(reqs.get(id)!)));
        const done = () => void readsOut.set(id, readsOut.get(id)! - 1);
        void sent.then(done, done);
        return sent;
      }
      const { action } = body!;
      if (action === "decline") {
        if (!refusedByMe.has(id) && !yeses.has(id)) bad.push("a decline nobody asked for");
        declines.set(id, (declines.get(id) ?? 0) + 1);
        if (declines.get(id)! > 3) bad.push("more than three declines");
      }
      if (action === "accept") {
        if (!yeses.has(id)) bad.push("accept without a yes");
        return reply("accept", () => {
          const r = reqs.get(id)!;
          if (r.status === "accepted") return calls.get(r.callId!)!.state === "accepted" ? viewCall(calls.get(r.callId!)!) : fail("conflict", 409);
          if (r.status !== "pending" || live()) return fail("conflict", 409);
          if (ownNow !== "ready") return fail(ownNow, 409);
          if (rand() < 0.08) return fail("not_available", 409);
          count("theirs accepted");
          return viewCall(makeCall(r));
        });
      }
      return reply(action!, () => {
        const r = reqs.get(id)!;
        if (r.status !== "pending") return fail("conflict", 409);
        r.status = action === "cancel" ? "cancelled" : "closed";
        tellReq(r);
        return viewReq(r);
      });
    }
    const c = calls.get(id)!;
    if (method === "GET") return reply("get", () => viewCall(c));
    const e = ends.get(id) ?? { open: 0, ok: 0, total: 0 };
    if (e.open > 0) bad.push("two Ends at once");
    if (e.ok > 0) bad.push("End after an answered End");
    if (connected.has(id) && !hungUp.has(id)) bad.push("End of a call that connected");
    e.open += 1;
    e.total += 1;
    ends.set(id, e);
    count("end");
    const sent = reply("end", () => { endCall(c); return viewCall(c); });
    void sent.then(() => { e.open -= 1; e.ok += 1; }, () => { e.open -= 1; });
    return sent;
  };
  const wordAt = new Map<string, number>();
  function told<T>(ask: () => Promise<T>): Promise<T> {
    const sent = ask();
    void sent.then((out) => {
      const items = ((out as { items?: Req[] }).items ?? [out]) as Req[];
      for (const { id, status } of items) if (status === "pending") { wordAt.set(id, clock.now()); if (!heardAt.has(id)) heardAt.set(id, clock.now()); }
    }, () => undefined);
    return sent;
  }
  const getProfile = (id: string) => {
    profileReads.set(id, (profileReads.get(id) ?? 0) + 1);
    const heard = [...reqs.values()].filter((r) => r.from === id && known.has(r.id)).length;
    if (profileReads.get(id)! > heard) bad.push("a profile read that no new request asked for");
    return ask("profile", () => ({ handle: `name of ${id}` }));
  };

  const scope = new SessionScope({ api: { send, getProfile } as never, bus, schedule: clock.setTimer });
  const friendApi = new FakeApi([], { mode: "auto", now: clock.now });
  const controller = new CallController({
    api: friendApi as CallApi, practiceApi: createPracticeCallApi(scope.api), selfId: ME, now: clock.now, setTimer: clock.setTimer,
    media, acceptEnabled: true, blockPeer: () => Promise.resolve(),
  });
  const unsubscribe = bus.subscribe((event) => controller.handleEvent(event));
  scope.owned("calls", () => ({
    finish: () => { const c = controller.snapshot(); controller.hangUp(c.gen, c.callId); unsubscribe(); controller.destroy(); return Promise.resolve(); },
    close: () => { unsubscribe(); controller.destroy(); },
  }));
  /** The phone's question: mostly known, else answered by the person, late, never, or it fails. */
  let mic: "granted" | "denied" | "none" = "none";
  let questions = 0;
  const outNow = new Map<number, number>();
  let questionNo = 0;
  let frontAt = -Infinity;
  let grantedAt = -Infinity;
  const withMicrophone = () => mic === "granted" || (clock.now() - grantedAt <= 1_000&& (count("granted and denied in one step"), true));
  const knownAnswer = rand() < 0.4;
  const requestMicrophone = (): Promise<"granted" | "denied"> => {
    questions += 1;
    if (questions > 1) count("asked anew while one was out");
    if ([...outNow.values()].some((at) => clock.now() - at < 60_000 && frontAt < at)) bad.push("two questions of the phone at once, without a reason");
    const no = (questionNo += 1);
    outNow.set(no, clock.now());
    trace(`QUESTION ${no}`);
    count("question");
    return new Promise<"granted" | "denied">((done, fails) => {
      const what = knownAnswer ? 0 : rand();
      if (what > 0.97) return count("question never answered");
      later(what < 0.4 ? 5 : 70_000 * rand() * rand(), () => {
        questions -= 1;
        outNow.delete(no);
        trace(`ANSWER ${no} ${what > 0.94 ? "fails" : what > 0.8 ? "denied" : "granted"}`);
        if (what > 0.94) { mic = "denied"; return fails(new Error("x")); }
        mic = what > 0.8 ? "denied" : "granted";
        if (mic === "granted") grantedAt = clock.now();
        done(mic);
      });
    });
  };
  const practice = practiceRuntimeFor(scope, { selfId: ME as never, calls: { controller, requestMicrophone } as unknown as CallRuntime, now: clock.now, setTimer: clock.setTimer })!;

  const overlay = () => overlayShown(controller.snapshot());
  let seq = 0;
  let face = "";
  let faceSince = 0;
  const look2 = () => {
    const a = practice.answer.snapshot();
    const now = JSON.stringify([a.card?.id, a.inCall]);
    if (now !== face) { face = now; seq += 1; faceSince = clock.now(); }
  };
  practice.answer.subscribe(look2);
  let tapped: { id: string; seq: number; at: number } | null = null;
  const model = createPracticeCard({ ...practice.answer, yes: (id) => {
    count("yes through the microphone");
    if (tapped === null || tapped.id !== id) bad.push("a yes nobody tapped");
    else {
      if (tapped.seq !== seq) bad.push("a yes for a card that has changed since the tap");
      if (clock.now() - tapped.at > 60_000) bad.push("a yes over 60 s after the tap");
    }
    if (!withMicrophone()) bad.push("a yes without the microphone");
    if (overlay()) bad.push("a yes under a call");
    if (phase !== "run") bad.push("a yes after sign-out began");
    if (practice.answer.snapshot().card?.id !== id) bad.push("a yes for a card that is not shown");
    if (overAt.has(id) && clock.now() - overAt.get(id)! > 12_000) count("a yes for a request long dead");
    yeses.add(id);
    count("yes");
    practice.answer.yes(id);
  } }, clock.setTimer);
  let stopModel = model.start();
  let profileOpen = true;
  let askTap = 0;
  const asking = createAsking({ microphone: practice.microphone, ask: (choice) => {
    count("ask through the microphone");
    if (!withMicrophone()) bad.push("an ask without the microphone");
    if (!profileOpen) bad.push("an ask after the profile was left");
    if (clock.now() - askTap > 60_000) bad.push("an ask over 60 s after the tap");
    return practice.ask(choice);
  } });
  let leave = asking.start();
  let shownLast = "";
  /** P5a2: when the server closed each request, which card was last seen, reads of each request that are out. */
  const overAt = new Map<string, number>();
  const refusedByMe = new Set<string>();
  let lastCard: string | null = null;
  let cardSince = 0;
  let coveredBy = "nothing";
  let missingSince: number | null = null;
  const watchCards = () => {
    for (const r of reqs.values()) if (r.status !== "pending" && !overAt.has(r.id)) overAt.set(r.id, clock.now());
    if (phase !== "run") return;
    const a = practice.answer.snapshot();
    const id = a.card?.id ?? null;
    if (id !== null && id !== lastCard) {
      cardSince = clock.now();
      count(`card drawn after ${coveredBy}`);
      if (clock.now() - (heardAt.get(id) ?? clock.now()) > 61_000) {
        count("an old card drawn");
        if (clock.now() - (wordAt.get(id) ?? -Infinity) > 1_000) bad.push(`an old card drawn on an old word after ${coveredBy}`);
      }
      const over = overAt.get(id);
      // A word may be 12 s old at most: one way there, one back, and the wait for the name.
      if (over !== undefined && clock.now() - over > 12_000) { bad.push(`a dead card drawn after ${coveredBy}`); trace(`DEAD ${id} closed ${((over - T0) / 1000).toFixed(1)} last word ${(((wordAt.get(id) ?? 0) - T0) / 1000).toFixed(1)} first heard ${(((heardAt.get(id) ?? 0) - T0) / 1000).toFixed(1)} by ${why.get(id)}`); }
    }
    if (id !== null && overAt.has(id) && clock.now() - Math.max(overAt.get(id)!, cardSince) > 140_000) bad.push("a dead card stands over 140 s");
    lastCard = id;
    if (overlay()) coveredBy = "a call or a ring";
    else if (a.text !== null) coveredBy = "a text";
    else if (a.connecting) coveredBy = "connecting";
    else if (id === null) coveredBy = "nothing";
    const living = [...reqs.values()].some((r) => r.to === ME && r.status === "pending" && !r.held && !refusedByMe.has(r.id) && !yeses.has(r.id)
      && known.has(r.id) && clock.now() - Date.parse(r.createdAt) > 3_000);
    const free = !overlay() && a.text === null && !a.connecting && id === null && practice.snapshot().phase !== "joining";
    if (quiet && living && free) missingSince ??= clock.now();
    else missingSince = null;
    if (missingSince !== null && clock.now() - missingSince > 13_000) bad.push("a living request is not shown, free phone, good network");
  };
  const tapOut = false;
  const readsOut = new Map<string, number>();
  const readsOf = new Map<string, number>();
  const look = (when: string) => {
    const line = JSON.stringify([practice.snapshot().phase, practice.snapshot().refusal, practice.answer.snapshot().connecting, controller.snapshot().phase]);
    if (line !== shownLast) trace(`   state ${line}`);
    shownLast = line;
    watchCards();
    if (phase !== "run") return;
    const a = practice.answer.snapshot();
    const q = practice.snapshot();
    const s = controller.snapshot();
    if (a.card !== null && overlay()) bad.push(`a card over a call or a ring (${when})`);
    if (a.card !== null && q.phase === "joining") { count("card while mine connects"); if (process.env.STRICT) bad.push("a card while my own call connects"); }
    if (a.card !== null && a.name === null) bad.push("a card without a name");
    if (a.card !== null && a.name !== "Someone" && a.name !== `name of ${a.card.requester}`) bad.push("a card with another person's name");
    if (s.practice !== undefined && s.peerId !== null && s.practice.peerName !== null && s.practice.peerName !== `name of ${s.peerId}`) bad.push("a call with another person's name");
  };
  const handles: { callId: string; handle: ReturnType<FakeMedia["handle"]> }[] = [];
  let joinsSeen = 0;
  let served = 0;
  let lastAsk = "none";
  const serve = () => {
    for (; joinsSeen < media.joins.length; joinsSeen += 1) {
      const j = media.joins[joinsSeen]!;
      count("join");
      const c = calls.get(j.callId);
      if (c !== undefined && c.req.to === ME && !yeses.has(c.req.id)) bad.push("joined theirs without a yes");
      if (rand() < 0.05) continue;
      later(rand() < 0.15 ? 22_000 * rand() : 2_000 * rand(), () => {
        if (rand() < 0.1) return j.reject(new Error("no room"));
        const handle = media.handle(CONNECTED_STATE);
        handles.push({ callId: j.callId, handle });
        j.resolve(handle);
      });
    }
    for (; served < friendApi.requests.length; served += 1) {
      const { op, args, resolve, reject } = friendApi.requests[served]!;
      const id = args[0] as string;
      later(300 * rand(), () => {
        if (op === "accept") {
          if (live()) return reject(new ApiError("conflict", 409));
          friends.set(id, "accepted");
          count("friend's call");
          sweep();
        } else if (op !== "get") friends.set(id, "ended");
        const state = friends.get(id)!;
        resolve({ call: { ...incoming(clock, { id: id as never }), caller: friendCaller.get(id)!, state: (state === "ended" ? "ended" : state) as never }, acceptedByThisSession: state === "accepted" ? true : undefined } as never);
      });
    }
    const s = controller.snapshot();
    if (s.phase === "active" && s.callId !== null && !connected.has(s.callId)) {
      connected.add(s.callId);
      const c = calls.get(s.callId);
      if (c !== undefined) count(c.req.from === ME ? "connected mine" : "connected theirs");
    }
    for (const { handle, callId } of handles) {
      const on = s.phase === "active" && s.callId === callId;
      if (handle.captureBegins > 0 && handle.released === 0 && !on) bad.push("microphone open without a call");
    }
    const q = practice.snapshot().phase;
    if (q !== lastAsk && ["active", "accepting"].includes(s.phase)) {
      if (q === "noCall") bad.push("an ending text set under a call");
      if (q === "refused" || q === "notSent") count(`my request ${q} under a call`);
    }
    lastAsk = q;
    look("later");
  };
  const friendCaller = new Map<string, string>();
  practice.answer.subscribe((s) => {
    if (phase === "finish" && (s.card !== null || s.text !== null || s.connecting)) bad.push("something of the asked side shown after sign-out began");
    if (phase === "closed" && (s.card !== null || s.name !== null)) bad.push("something shown after close");
  });
  let askBusy = false;
  const step = () => {
    const a = practice.answer.snapshot();
    const q = practice.snapshot();
    const c = controller.snapshot();
    const r = rand();
    if (r < 0.08 && reqs.size < 12) {
      const from = pick(people);
      if (![...reqs.values()].some((o) => o.status === "pending" && (o.from === from || (o.from === ME && o.to === from)))) {
        const o: Req = { id: nextId("treq"), from, to: ME, status: "pending", createdAt: new Date(clock.now()).toISOString(), held: live() };
        reqs.set(o.id, o);
        later(life, () => { if (o.status === "pending") { o.status = "closed"; why.set(o.id, "its end"); tellReq(o); } });
        if (!o.held) publish({ type: "talk.request.received", request: viewReq(o) });
      }
    } else if (r >= 0.08 && r < 0.20 && asks < 8 && !overlay() && !a.connecting && ["none", "noCall", "refused", "notSent"].includes(q.phase)) {
      if (q.phase === "notSent") practice.dismiss();
      asks += 1;
      if (!askBusy) {
        askBusy = true;
        askTap = clock.now();
        void asking.tap({ to: pick(people) as never, name: "", language: "ur", promptId: "practice_short" } as never)
          .then((what) => { askBusy = false; count(`tap: ${what}`); });
      }
    } else if (r >= 0.20 && r < 0.36 && a.card !== null) {
      const v = model.get();
      if (v.kind !== "card" || v.requestId !== a.card.id) bad.push("the card shown is not the runtime's");
      if (!tapOut) {
        if (clock.now() - faceSince < 1_000) count("tap in the first second");
        else tapped = { id: a.card.id, seq, at: clock.now() };
      }
      model.yes(a.card.id);
    }
    else if (r >= 0.36 && r < 0.38 && a.card !== null) { count("not now"); refusedByMe.add(a.card.id); practice.answer.notNow(a.card.id); }
    else if (r >= 0.38 && r < 0.385 && a.connecting) { count("cancel theirs"); gaveUp.add(a.answering!); practice.answer.cancel(); }
    else if (r >= 0.39 && r < 0.393 && ["sending", "unsure", "waiting", "joining"].includes(q.phase)) { count("cancel mine"); cancelled.push(clock.now()); practice.cancel(); }
    else if (r >= 0.40 && r < 0.40 + closes && a.text !== null) practice.answer.dismiss(a.answering!);
    else if (r >= 0.90 && r < 0.906) {
      count("asleep");
      deaf = rand() < 0.5;
      const from = clock.now();
      clock.skip(200_000 * rand());
      sleeps.push([from, clock.now()]);
      clock.advance(0);
      deaf = false;
      frontAt = clock.now();
      practice.foreground();
      const c2 = practice.answer.snapshot().card;
      if (c2 !== null && clock.now() - (heardAt.get(c2.id) ?? clock.now()) > 70_000) bad.push("an old card stands on return");
    } else if (r >= 0.91 && r < 0.92) { leave(); profileOpen = false; }
    else if (r >= 0.92 && r < 0.95 && !profileOpen && !askBusy) { leave = asking.start(); profileOpen = true; }
    else if (r >= 0.48 && r < 0.50) { controller.refresh(); practice.online(); }
    else if (r >= 0.50 && r < 0.52) { frontAt = clock.now(); practice.foreground(); }
    else if (r >= 0.52 && r < 0.522) ownNow = ownNow === "ready" ? pick(["practice_off", "email_not_confirmed"]) : "ready";
    else if (r >= 0.525 && r < 0.54 && c.phase === "idle" && !live()) {
      count("ring");
      const id = `call_${String((n += 1)).padStart(22, "R")}`;
      const caller = pick(people);
      friends.set(id, "ringing");
      friendCaller.set(id, caller);
      controller.handleEvent(ringing(incoming(clock, { id: id as never, caller: caller as never })) as never);
    } else if (r >= 0.56 && r < 0.60 && c.phase === "incomingRinging") controller.accept(c.gen, c.callId);
    else if (r >= 0.60 && r < 0.63 && c.phase !== "idle") {
      if (c.phase === "ended") controller.dismiss(c.gen);
      else { if (c.callId !== null) hungUp.add(c.callId); controller.hangUp(c.gen, c.callId); }
    } else if (r >= 0.64 && r < 0.65) {
      const theirs = [...reqs.values()].filter((o) => o.status === "pending" && o.from !== ME);
      if (theirs.length > 0) { const o = pick(theirs); o.status = "cancelled"; why.set(o.id, "the asker's cancel"); tellReq(o); }
    }
    look("after a step");
  };
  const tick = async (ms: number) => { clock.advance(ms); await flush(); serve(); await flush(); serve(); };
  /** Both sides want the phone, nobody has it, and it stays so. */
  let stuckSince: number | null = null;
  /** When another call or a ring was last seen on the phone, and when I last cancelled my own request. */
  let busyAt = -Infinity;
  const cancelled: number[] = [];
  const watchBoth = () => {
    const both = practice.answer.snapshot().connecting && practice.snapshot().phase === "joining" && !overlay();
    if (!both) stuckSince = null;
    else if ((stuckSince ??= clock.now()) + 12_000 < clock.now()) bad.push("both sides wait for the phone for over 12 s");
    if (both) count("both want the phone");
    if (overlay()) busyAt = clock.now();
    for (const c of calls.values()) if (c.req.from === ME && overlay() && clock.now() - c.at < 13_000) underOther.add(c.id);
  };
  const steps = 60 + Math.floor(rand() * 200);
  for (let i = 0; i < steps; i += 1) { step(); await flush(); serve(); await tick(rand() < 0.8 ? 250 : 1000); watchBoth(); }

  if (rand() < 0.4) {
    count("sign-out");
    let settled = false;
    const cur = controller.snapshot();
    if (cur.callId !== null) hungUp.add(cur.callId);
    const over = scope.drain();
    phase = "finish";
    if (rand() < 0.5) stopModel();
    const a = practice.answer.snapshot();
    if (a.card !== null || a.text !== null || a.connecting || a.name !== null) bad.push("the asked side shows something after sign-out began");
    if (practice.own.get() !== null) bad.push("own state kept after sign-out began");
    void over.then(() => { settled = true; phase = "closed"; });
    for (let i = 0; i < 24 && !settled; i += 1) await tick(250);
    if (!settled) bad.push("sign-out took over 6 s");
    const joins = media.joins.length;
    const q = practice.snapshot();
    if (q.phase !== "none" || q.name !== null || practice.answer.snapshot().name !== null) bad.push("something kept after close");
    for (let i = 0; i < 70; i += 1) await tick(1000);
    if (media.joins.length !== joins) bad.push("joined after close");
    if (handles.some(({ handle }) => handle.released === 0)) bad.push("a room kept after sign-out");
  } else {
    quiet = true;
    count("quiet");
    for (let i = 0; i < 110; i += 1) {
      if (i === 5) { controller.refresh(); practice.online(); }
      const c = controller.snapshot();
      const text = practice.answer.snapshot();
      if (i % 25 === 24 && text.text !== null) practice.answer.dismiss(text.answering!);
      if (c.phase === "ended") controller.dismiss(c.gen);
      if (c.phase === "incomingRinging") controller.hangUp(c.gen, c.callId);
      await tick(1000);
      watchBoth();
    }
    if (practice.answer.snapshot().connecting) bad.push("connecting for ever");
    if (["sending", "unsure", "waiting", "joining"].includes(practice.snapshot().phase)) bad.push(`my request stays at ${practice.snapshot().phase}`);
    if (practice.own.get() !== ownNow) bad.push("own state wrong after a socket open with a good network");
    if (flaky === 0) for (const c of calls.values()) {
      const e = ends.get(c.id)?.total ?? 0;
      if (!slept(c.at) && !connected.has(c.id) && e === 0 && !media.joins.some((j) => j.callId === c.id)) {
        count(c.req.from === ME ? "mine: never tried, no End" : "theirs: never tried, no End");
        if (c.req.from === ME && !underOther.has(c.id)) bad.push(`mine accepted, phone free, never tried nor ended (cancelled ${cancelled.length})`);
        if (c.req.to === ME) bad.push("a yes of mine that was neither joined nor ended, with a perfect network");
      }
    }
  }
  return [...new Set(bad)];
}

it("random orders", async () => {
  const found: Record<string, number[]> = {};
  for (let seed = FIRST; seed < FIRST + RUNS; seed += 1) {
    for (const what of await run(seed)) (found[what] ??= []).push(seed);
  }
  const lines = Object.entries(found).map(([what, seeds]) => `${what}: ${seeds.length} (${seeds.slice(0, 6).join(",")})`);
  process.stdout.write(`${JSON.stringify(seen)}\n${lines.join("\n")}\n`);
  expect(lines).toEqual([]);
}, 600_000);

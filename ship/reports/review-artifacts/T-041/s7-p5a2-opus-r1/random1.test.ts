// Review of T-041 S7 P6a/P6b1: the real runtime, joiner and call controller against a stand-in server, random orders.
import { ApiError } from "../src/api/errors";
import type { CallApi, PracticeCallApi, PracticeCallView } from "../src/calls/callApi";
import { CallController } from "../src/calls/CallController";
import { EventBus, type BusEvent } from "../src/events/bus";
import { createAnswerJoiner } from "../src/practice/answerJoiner";
import { createAnswerRuntime, type AnswerRuntime } from "../src/practice/AnswerRuntime";
import type { PracticeApi } from "../src/practice/practiceApi";
import { CONNECTED_STATE, FakeApi, FakeClock, FakeMedia, incoming, ringing } from "../test-support/callFakes";
import { ME } from "../test-support/fixtures";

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

async function run(seed: number): Promise<string[]> {
  const rand = rng(seed);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(rand() * items.length)]!;
  const bad: string[] = [];
  const log: string[] = [];
  const clock = new FakeClock();
  const bus = new EventBus();
  const media = new FakeMedia([]);
  const flaky = rand() < 0.6 ? 0.25 : 0;
  type Req = { id: string; from: string; status: string; callId?: string; createdAt: string };
  type SCall = { id: string; req: Req; state: string; mine: boolean; at: number };
  const reqs = new Map<string, Req>();
  const calls = new Map<string, SCall>();
  const stored = new Set<string>();
  const maybe = new Set<string>();
  const yeses = new Set<string>();
  const ends = new Map<string, { open: number; ok: number; total: number }>();
  const connected = new Set<string>();
  const hungUp = new Set<string>();
  let phase: "run" | "finish" | "closed" = "run";
  let quiet = false;
  let n = 0;

  const later = (ms: number, act: () => void) => void clock.setTimer(act, ms);
  const publish = (event: object) => later(rand() * 1500, () => {
    if (phase === "closed" || (!quiet && rand() < 0.2)) return;
    bus.publish({ v: 1, eventId: "e", ...event } as unknown as BusEvent);
  });
  const viewReq = (r: Req) => ({ kind: "practice", requester: r.from, recipient: ME, language: "ur", promptId: "practice_short",
    expiresAt: new Date(Date.parse(r.createdAt) + 60_000).toISOString(), id: r.id, status: r.status, createdAt: r.createdAt,
    ...(r.status === "accepted" ? { callId: r.callId } : {}) });
  const viewCall = (c: SCall) => ({ call: { id: c.id, kind: "practice", requestId: c.req.id, caller: c.req.from, callee: ME, language: "ur",
    state: c.state, createdAt: c.req.createdAt, endsAt: new Date(clock.now() + 1.8e6).toISOString() },
    acceptedByThisSession: c.state === "accepted" ? c.mine : undefined }) as unknown as PracticeCallView;
  const endCall = (c: SCall) => {
    if (c.state === "ended") return;
    c.state = "ended";
    publish({ type: "call.ended", callId: c.id, reason: "ended" });
  };
  /** Runs `act` on the server after a delay; the reply may be lost, before or after it was done. */
  const ask = <T>(op: string, act: () => T, signal?: AbortSignal): Promise<T> => {
    if (phase === "closed") bad.push(`${op} after close`);
    if (phase === "finish" && op !== "end") bad.push(`${op} after sign-out began`);
    return new Promise<T>((resolve, reject) => {
      const lost = !quiet && rand() < flaky ? pick(["before", "after", "503", "hang"]) : "no";
      signal?.addEventListener("abort", () => reject(new ApiError("network", 0)));
      later(rand() < 0.1 ? 4000 * rand() : 300 * rand(), () => {
        if (lost === "hang") return op === "one" || op === "list" || op === "decline" ? later(9_000, () => reject(new ApiError("network", 0))) : undefined;
        if (lost === "before") return reject(new ApiError("network", 0));
        let out: T;
        try { out = act(); } catch (error) { return reject(error); }
        later(300 * rand(), () => (lost === "after" ? reject(new ApiError("network", 0)) : lost === "503" ? reject(new ApiError("internal", 503)) : resolve(out)));
      });
    });
  };
  const fail = (code: string, status: number): never => { throw new ApiError(code as never, status); };
  const api: PracticeApi = {
    create: () => Promise.reject(new Error("no")), ownState: () => Promise.reject(new Error("no")),
    list: () => ask("list", () => [...reqs.values()].filter((r) => r.status === "pending").map(viewReq) as never),
    one: (id) => ask("one", () => viewReq(reqs.get(id)!) as never),
    act: (id, action) => ask(action, () => {
      const r = reqs.get(id)!;
      if (r.status !== "pending") fail("conflict", 409);
      r.status = "closed";
      return viewReq(r) as never;
    }),
  };
  const practice: PracticeCallApi = {
    accept: (id, signal) => {
      if (!yeses.has(id)) bad.push("accept without a yes");
      return ask("accept", () => {
        const r = reqs.get(id)!;
        if (r.status === "accepted") {
          const c = calls.get(r.callId!)!;
          return c.mine && c.state === "accepted" ? viewCall(c) : fail("conflict", 409);
        }
        if (r.status !== "pending") return fail("conflict", 409);
        r.status = "accepted";
        r.callId = `call_${String((n += 1)).padStart(22, "0")}`;
        const c: SCall = { id: r.callId, req: r, state: "accepted", mine: true, at: clock.now() };
        calls.set(c.id, c);
        publish({ type: "talk.request.updated", request: viewReq(r) });
        later(30_000, () => (connected.has(c.id) ? undefined : endCall(c)));
        return viewCall(c);
      }, signal);
    },
    get: (id, signal) => ask("get", () => viewCall(calls.get(id)!), signal),
    end: (id, signal) => {
      const e = ends.get(id) ?? { open: 0, ok: 0, total: 0 };
      if (e.open > 0) bad.push("two Ends at once");
      if (e.ok > 0) bad.push("End after an answered End");
      if (connected.has(id) && !hungUp.has(id)) bad.push("End of a call that connected");
      e.open += 1;
      e.total += 1;
      ends.set(id, e);
      // P9c: three tries, and once more at sign-out while the call is younger than 30 s.
      if (e.total > 3 && phase !== "finish") count("a fourth End in the moment of sign-out");
      if (e.total > 4) bad.push("more than four Ends");
      if (e.total > 3 && clock.now() - calls.get(id)!.at > 35_000) bad.push("a fourth End of an old call");
      count("end");
      const sent = ask("end", () => { endCall(calls.get(id)!); return viewCall(calls.get(id)!); }, signal);
      const done = (ok: number) => { e.open -= 1; e.ok += ok; };
      void sent.then(() => done(1), () => done(0));
      return sent;
    },
  };
  const controller = new CallController({
    api: new FakeApi([], { mode: "auto", now: clock.now }) as CallApi, practiceApi: practice, selfId: ME, now: clock.now, setTimer: clock.setTimer,
    media, acceptEnabled: true,
    blockPeer: (peer) => ask("block", () => undefined).then(() => undefined).catch((e) => { throw e; }).then(() => {
      if (blockRefused.delete(peer)) throw new ApiError("invalid_request", 400);
      stored.add(peer);
      for (const r of reqs.values()) if (r.from === peer && r.status === "pending") r.status = "closed";
      for (const c of calls.values()) if (c.req.from === peer) endCall(c);
      publish({ type: "block.applied", accountId: peer });
    }, (error: unknown) => { maybe.add(peer); throw error; }),
  });
  const blockRefused = new Set<string>();
  bus.subscribe((event) => controller.handleEvent(event));
  const joiner = createAnswerJoiner({ calls: controller, bus, selfId: ME as never, peerName: () => "x", report: (slot) => runtime.callSlot(slot) });
  const runtime: AnswerRuntime = createAnswerRuntime({ api, calls: practice, bus, selfId: ME as never, now: clock.now, setTimer: clock.setTimer, joiner,
    subscribeBlocks: (l) => controller.subscribeBlocks(l),
    ...({ readProfile: () => Promise.resolve({ handle: "x" }) } as object) } as never);
  controller.subscribe(joiner.observe);
  runtime.subscribe((s) => {
    if (phase === "closed") bad.push("told after close");
    if (phase === "finish" && (s.card !== null || s.text !== null || s.connecting)) bad.push("something shown after sign-out began");
    if (s.card !== null && (stored.has(s.card.requester) || maybe.has(s.card.requester))) bad.push("a card of a blocked person");
    if (s.card !== null && controller.snapshot().phase !== "idle" && controller.snapshot().overlay && controller.snapshot().phase !== "ended"
      && controller.snapshot().phase !== "joining") bad.push("a card over a call");
  });
  const handles: { callId: string; handle: ReturnType<FakeMedia["handle"]> }[] = [];
  let joinsSeen = 0;
  const serveMedia = () => {
    for (; joinsSeen < media.joins.length; joinsSeen += 1) {
      const j = media.joins[joinsSeen]!;
      count("join");
      const c = calls.get(j.callId);
      if (c !== undefined && !yeses.has(c.req.id)) bad.push("joined without a yes");
      if (rand() < 0.1) continue;
      later(rand() < 0.15 ? 22_000 * rand() : 2_000 * rand(), () => {
        if (rand() < 0.15) return j.reject(new Error("no room"));
        const handle = media.handle(CONNECTED_STATE);
        handles.push({ callId: j.callId, handle });
        j.resolve(handle);
      });
    }
    const s = controller.snapshot();
    if (s.phase === "active" && s.callId !== null) { if (!connected.has(s.callId)) count("connected"); connected.add(s.callId); }
    for (const { handle, callId } of handles) {
      const live = s.phase === "active" && s.callId === callId;
      if (handle.captureBegins > 0 && handle.released === 0 && !live) bad.push("microphone open without a call");
      if (handle.captureBegins > 1) bad.push("microphone twice");
    }
  };
  const step = () => {
    const s = runtime.snapshot();
    const c = controller.snapshot();
    const r = rand();
    if (r < 0.10 && reqs.size < 8) {
      const from = pick(people);
      if (!stored.has(from) && ![...reqs.values()].some((q) => q.from === from && q.status === "pending")) {
        const q: Req = { id: `treq_${String((n += 1)).padStart(22, "0")}`, from, status: "pending", createdAt: new Date(clock.now()).toISOString() };
        reqs.set(q.id, q);
        publish({ type: "talk.request.received", request: viewReq(q) });
      }
    } else if (r < 0.30 && s.card !== null) { log.push("yes"); yeses.add(s.card.id); count("yes"); runtime.yes(s.card.id); }
    else if (r < 0.33 && s.card !== null) runtime.notNow(s.card.id);
    else if (r < 0.345 && s.connecting) { count("cancel"); runtime.cancel(); }
    else if (r < 0.45 && s.text !== null) runtime.dismiss(s.answering!);
    else if (r < 0.47) runtime.online();
    else if (r < 0.49) { runtime.foreground(); controller.refresh(); }
    else if (r < 0.495) {
      const peer = pick(people);
      if (rand() < 0.4) blockRefused.add(peer);
      count("block");
      void controller.blockPeer(peer);
    } else if (r < 0.54 && c.phase === "idle") {
      count("ring");
      controller.handleEvent(ringing(incoming(clock, { id: `call_${String((n += 1)).padStart(22, "R")}` as never, caller: pick(people) as never })) as never);
    } else if (r < 0.60 && c.phase !== "idle") {
      if (c.phase === "ended") controller.dismiss(c.gen);
      else { if (c.callId !== null) hungUp.add(c.callId); controller.hangUp(c.gen, c.callId); }
    } else if (r < 0.62) {
      const open = [...reqs.values()].filter((q) => q.status === "pending");
      if (open.length > 0) { const q = pick(open); q.status = pick(["cancelled", "closed"]); publish({ type: "talk.request.updated", request: viewReq(q) }); }
    }
  };
  const tick = async (ms: number) => { clock.advance(ms); await flush(); serveMedia(); await flush(); serveMedia(); };
  const steps = 60 + Math.floor(rand() * 200);
  for (let i = 0; i < steps; i += 1) { step(); await flush(); serveMedia(); await tick(rand() < 0.8 ? 250 : 1000); }

  if (rand() < 0.5) {
    count("finish");
    let settled = false;
    const owedNow = [...calls.values()].length;
    void owedNow;
    // As the scope does it: the calls first, then this side; 5 s at most.
    const c = controller.snapshot();
    if (c.callId !== null) hungUp.add(c.callId);
    controller.hangUp(c.gen, c.callId);
    controller.destroy();
    const over = runtime.finish(); // in the same moment as the calls' own end
    phase = "finish";
    if (runtime.snapshot().card !== null || runtime.snapshot().text !== null || runtime.snapshot().connecting) bad.push("shown after finish");
    void over.then(() => (settled = true));
    for (let i = 0; i < 20 && !settled; i += 1) await tick(250);
    phase = "closed";
    runtime.close();
    const joins = media.joins.length;
    for (let i = 0; i < 40; i += 1) await tick(1000);
    if (media.joins.length !== joins) bad.push("joined after close");
    if (handles.some(({ handle }) => handle.released === 0)) bad.push("a room kept after sign-out");
  } else {
    quiet = true;
    count("quiet");
    for (let i = 0; i < 24; i += 1) await tick(1000);
    for (const call of calls.values()) {
      if (call.state === "accepted" && !connected.has(call.id) && clock.now() - call.at > 15_000 && (ends.get(call.id)?.total ?? 0) === 0
        && controller.snapshot().callId !== call.id && !joiningOrWaiting()) {
        count("left to the server's 30 s");
        if (flaky === 0) bad.push("an accepted call neither joined nor ended, with a perfect network");
      }
    }
  }
  function joiningOrWaiting() { return runtime.snapshot().connecting; }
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

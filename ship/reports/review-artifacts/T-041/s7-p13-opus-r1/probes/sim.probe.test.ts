// Random orders with the real runtime, machine, joiner, call controller and session scope, against a stand-in server.
// SIM_RUNS (default 1500) and SIM_FROM (default 1) choose the seeds; SIM_MODE is `calm` (network always good) or `rough`.
import type { TalkRequest } from "@yaarian/shared";

import { ApiError } from "../../../projects/yaarian/apps/mobile/src/api/errors";
import { RoomTokenError, type CallApi, type PracticeCallApi, type PracticeCallView, type RoomToken } from "../../../projects/yaarian/apps/mobile/src/calls/callApi";
import { CallController } from "../../../projects/yaarian/apps/mobile/src/calls/CallController";
import type { MediaPort } from "../../../projects/yaarian/apps/mobile/src/calls/callTypes";
import { EventBus } from "../../../projects/yaarian/apps/mobile/src/events/bus";
import { createAskJoiner, type Joiner } from "../../../projects/yaarian/apps/mobile/src/practice/askJoiner";
import type { PracticeApi } from "../../../projects/yaarian/apps/mobile/src/practice/practiceApi";
import { createPracticeRuntime, type PracticeRuntime } from "../../../projects/yaarian/apps/mobile/src/practice/PracticeRuntime";
import { SessionScope } from "../../../projects/yaarian/apps/mobile/src/sync/sessionScope";
import { CONNECTED_STATE, endedEvent, FakeApi, FakeClock, FakeHandle, incoming, ringing, validToken } from "../../../projects/yaarian/apps/mobile/test-support/callFakes";
import { FRIEND, ME } from "../../../projects/yaarian/apps/mobile/test-support/fixtures";
import { CHOICE, flush } from "./world";

const RUNS = Number(process.env.SIM_RUNS ?? 1500);
const FROM = Number(process.env.SIM_FROM ?? 1);
const MODE = process.env.SIM_MODE ?? "rough";
const STEP_MS = 100;
const ACTIVE_MS = 120_000;
const TOTAL_MS = 330_000;

function random(seed: number) {
  let a = seed * 2_654_435_761;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  return { chance: (p: number) => next() < p, between: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo)) };
}

/** That the runs reach what they are meant to reach. */
const totals = { asked: 0, yes: 0, connected: 0, walkedAway: 0, yesAfterWalkingAway: 0, endsByApp: 0, endsByController: 0, signedOut: 0, yesLostNotLeft: 0 };

const id = (kind: string, n: number) => `${kind}_${String(n).padStart(22, "0")}`;

interface Row {
  request: TalkRequest;
  /** The server ends a call with one person in it 30 s after the yes. */
  acceptedAt: number | null;
  callOver: boolean;
  joined: boolean;
  ends: { at: number; by: "app" | "controller" }[];
  key: string;
}

async function one(seed: number): Promise<string[]> {
  const rnd = random(seed);
  const calm = MODE === "calm";
  const clock = new FakeClock();
  const zero = clock.now();
  const at = () => clock.now() - zero;
  const broken: string[] = [];
  const say = (line: string): void => void (process.env.SIM_TRACE ? process.stdout.write(`T ${(at() / 1000).toFixed(2)} ${line}\n`) : undefined);
  const traced = <T extends object>(who: string, target: T): T => new Proxy(target, { get: (object, key) => {
    const value = Reflect.get(object, key) as unknown;
    if (typeof value !== "function") return value;
    return (...args: unknown[]) => {
      const n = `${who}.${String(key)}(${args.map((arg) => (typeof arg === "string" ? arg.replace(/0{5,}/, "") : typeof arg)).join(",")})`;
      say(`-> ${n}`);
      const made = (value as (...given: unknown[]) => unknown).apply(object, args);
      if (made instanceof Promise) void made.then(() => say(`<- ${n} ok`), (error: unknown) => say(`<- ${n} failed ${String((error as { status?: number }).status)}`));
      return made;
    };
  } });
  const bus = new EventBus();
  const outages = calm ? [] : Array.from({ length: rnd.between(0, 3) }, () => {
    const from = rnd.between(0, ACTIVE_MS);
    return [from, from + rnd.between(500, 25_000)] as const;
  });
  const up = (ms = at()) => !outages.some(([from, to]) => ms >= from && ms < to);
  const rows: Row[] = [];
  let over = false; // the scope is closed
  let sentAfterClose = 0;
  let friendRingUntil = -1;
  let busyAt: number[] = [];
  /** When the person walked away (Cancel, sign-out), by request index. */
  const left = new Map<Row, number>();
  const connected = new Map<Row, number>();

  const event = (request: TalkRequest) => {
    const lost = !up() || rnd.chance(calm ? 0.3 : 0.4);
    say(`server: ${request.id.replace(/0{5,}/, "")} is ${request.status}${lost ? ", event lost" : ""}`);
    const publish = () => (over ? undefined : bus.publish({ v: 1, eventId: "evt", type: "talk.request.updated", request } as never));
    if (!lost) clock.setTimer(publish, rnd.between(20, 1_500));
  };
  const endCall = (row: Row) => {
    if (row.callOver) return;
    row.callOver = true;
    if (up() && !rnd.chance(0.3)) clock.setTimer(() => (over ? undefined : bus.publish(endedEvent(row.request.callId!) as never)), rnd.between(20, 800));
  };
  const change = (row: Row, status: "accepted" | "closed" | "cancelled") => {
    if (row.request.status !== "pending") return;
    row.request = { ...row.request, status, ...(status === "accepted" ? { callId: id("call", rows.indexOf(row) + 1) } : {}) } as TalkRequest;
    if (status === "accepted") {
      row.acceptedAt = at();
      clock.setTimer(() => (row.joined ? undefined : endCall(row)), 30_000);
    }
    event(row.request);
  };

  /** One request over the network: it may never arrive, its answer may be lost, and it may hang. */
  function rpc<T>(limitMs: number | null, signal: AbortSignal | undefined, handle: () => T): Promise<T> {
    if (over) sentAfterClose += 1;
    return new Promise<T>((resolve, reject) => {
      const none = () => reject(new ApiError("network", 0));
      if (limitMs !== null) clock.setTimer(none, limitMs);
      signal?.addEventListener("abort", none);
      const hangs = !calm && rnd.chance(0.03);
      if (!up() || hangs) {
        if (!hangs && rnd.chance(0.5)) clock.setTimer(none, 50);
        return; // hangs until a limit or an abort
      }
      const delay = rnd.between(Number(process.env.SIM_MIN ?? 30), Number(process.env.SIM_MAX ?? 500));
      clock.setTimer(() => {
        let answer: { value: T } | { error: unknown };
        try {
          if (!calm && rnd.chance(0.03)) throw new ApiError("internal", 503);
          answer = { value: handle() };
        } catch (error) {
          answer = { error };
        }
        clock.setTimer(() => {
          if (!up() || (!calm && rnd.chance(0.03))) return rnd.chance(0.5) ? none() : undefined;
          if ("value" in answer) resolve(answer.value);
          else reject(answer.error);
        }, delay);
      }, delay);
    });
  }

  const find = (requestId: string) => rows.find((row) => row.request.id === requestId)!;
  const byCall = (callId: string) => rows.find((row) => row.request.callId === callId);
  const running = (row: Row) => row.request.status === "accepted" && !row.callOver;
  const api: PracticeApi = {
    create: (input) => rpc(10_000, undefined, () => {
      const { idempotencyKey } = input as { idempotencyKey: string };
      const same = rows.find((row) => row.key === idempotencyKey);
      if (same !== undefined) return same.request;
      if (rows.some((row) => row.request.status === "pending" || running(row))) throw new ApiError("conflict", 409);
      const row: Row = {
        key: idempotencyKey, acceptedAt: null, callOver: false, joined: false, ends: [],
        request: {
          id: id("treq", rows.length + 1), kind: "practice", requester: ME, recipient: FRIEND, language: "ur", promptId: "practice_short",
          status: "pending", createdAt: new Date(clock.now()).toISOString(), expiresAt: new Date(clock.now() + 60_000).toISOString(),
        } as TalkRequest,
      };
      rows.push(row);
      if (rnd.chance(0.75)) clock.setTimer(() => change(row, "accepted"), rnd.between(300, 55_000));
      else if (rnd.chance(0.5)) clock.setTimer(() => change(row, "closed"), rnd.between(300, 55_000));
      clock.setTimer(() => change(row, "closed"), 60_000);
      return row.request;
    }),
    one: (requestId) => rpc(10_000, undefined, () => find(requestId).request),
    list: () => rpc(10_000, undefined, () => rows.filter((row) => row.request.status === "pending" || running(row)).map((row) => row.request)),
    act: (requestId) => rpc(10_000, undefined, () => {
      const row = find(requestId);
      if (row.request.status !== "pending") throw new ApiError("conflict", 409);
      change(row, "cancelled");
      return row.request;
    }),
    ownState: () => Promise.reject(new Error("never asked")),
  };
  const view = (row: Row) => ({
    call: {
      id: row.request.callId, kind: "practice", requestId: row.request.id, caller: ME, callee: FRIEND, language: "ur",
      state: row.callOver ? "ended" : "accepted", createdAt: new Date(zero + row.acceptedAt!).toISOString(),
      endsAt: new Date(zero + row.acceptedAt! + 1_800_000).toISOString(),
    },
  }) as unknown as PracticeCallView;
  const calls = (by: "app" | "controller"): PracticeCallApi => traced(by, {
    accept: () => Promise.reject(new Error("never asked")),
    get: (callId, signal) => rpc(null, signal, () => view(byCall(callId)!)),
    end: (callId, signal) => {
      const row = byCall(callId);
      if (row === undefined) broken.push(`End for a call that is not this one's: ${callId}`);
      else row.ends.push({ at: at(), by });
      return rpc(null, signal, () => (endCall(row!), view(row!)));
    },
  } as PracticeCallApi);
  const friend = new FakeApi([], { mode: "manual", now: clock.now });
  const callApi = {
    createCall: friend.createCall, getCall: friend.getCall, act: friend.act,
    fetchRoomToken: (callId: string, signal?: AbortSignal): Promise<RoomToken> =>
      rpc(null, signal, () => {
        if (!running(byCall(callId)!)) throw new ApiError("forbidden" as never, 403);
        return validToken(clock.now());
      }).catch((error: ApiError) => {
        throw error.status === 0 ? new RoomTokenError("network") : new RoomTokenError("http", error.status);
      }),
  } as unknown as CallApi;
  const media: MediaPort = {
    join: async ({ callId, signal, token }) => {
      await token();
      const wait = rnd.between(200, calm ? 2_000 : 7_000);
      const works = up() && !(rnd.chance(calm ? 0 : 0.08));
      await new Promise<void>((resolve) => void clock.setTimer(resolve, wait));
      if (signal.aborted || !works) throw new Error("no room");
      const row = byCall(callId)!;
      if (running(row)) row.joined = true;
      return new FakeHandle(CONNECTED_STATE);
    },
  };

  const scope = new SessionScope({ api: {} as never, bus, schedule: clock.setTimer });
  const controller = new CallController({
    api: callApi, practiceApi: calls("controller"), selfId: ME, now: clock.now, setTimer: clock.setTimer, media,
    acceptEnabled: true, blockPeer: () => Promise.resolve(),
  });
  const stopEvents = bus.subscribe((item) => controller.handleEvent(item));
  scope.owned("calls", () => {
    const close = () => (stopEvents(), controller.destroy());
    return {
      close,
      finish: () => {
        const { gen, callId } = controller.snapshot();
        controller.hangUp(gen, callId);
        close();
        return Promise.resolve();
      },
    };
  });
  let keys = 0;
  const runtime: PracticeRuntime = scope.owned("practice", () => {
    const server = calls("app");
    const joiner: Joiner = createAskJoiner({
      calls: controller, read: server.get, end: server.end, takeBack: (callId) => controller.takeBackPractice(callId), bus, selfId: ME,
      setTimer: clock.setTimer, report: (slot) => made.callSlot(slot),
    });
    const made: PracticeRuntime = createPracticeRuntime({
      api: traced("api", api), endCall: server.end, bus, selfId: ME, now: clock.now, setTimer: clock.setTimer, newKey: () => `key-${(keys += 1)}`, joiner,
    });
    controller.subscribe(joiner.observe);
    joiner.observe(controller.snapshot());
    return made;
  })!;
  controller.subscribe((shot) => say(`controller ${shot.phase} ${String(shot.callId).replace(/0{5,}/, "")} overlay=${String(shot.overlay)}`));
  runtime.subscribe((shot) => say(`asker ${shot.phase} ${String(shot.refusal)}`));
  controller.subscribe((snapshot) => {
    const row = snapshot.callId === null ? undefined : byCall(snapshot.callId);
    if (snapshot.phase === "active" && row !== undefined && !connected.has(row)) connected.set(row, at());
  });

  const signOutAt = rnd.chance(0.25) ? rnd.between(500, ACTIVE_MS) : null;
  let drained = signOutAt === null;
  let drainedAt = 0;
  const lastRow = () => rows.at(-1);
  const walkAway = () => {
    const row = lastRow();
    if (row !== undefined && !connected.has(row) && !left.has(row)) left.set(row, at());
  };
  for (let ms = 0; ms < TOTAL_MS; ms += STEP_MS) {
    clock.advance(STEP_MS);
    await flush();
    if (over) {
      if (ms > ACTIVE_MS + 20_000) break;
      continue;
    }
    for (const [, to] of outages) if (to > ms && to <= ms + STEP_MS) runtime.online();
    const shot = controller.snapshot();
    const { phase } = runtime.snapshot();
    const friendCall = shot.phase !== "idle" && shot.callId !== null && byCall(shot.callId) === undefined;
    if (friendCall || shot.phase === "ended") busyAt = [...busyAt, ms];
    if (friendCall && shot.phase === "incomingRinging" && ms >= friendRingUntil) controller.hangUp(shot.gen, shot.callId);
    if (shot.phase === "ended" && rnd.chance(0.1)) controller.dismiss(shot.gen);
    if (shot.phase === "active" && rnd.chance(0.01)) {
      controller.hangUp(shot.gen, shot.callId);
    }
    if (signOutAt !== null && ms >= signOutAt && scope.state === "open") {
      walkAway();
      const began = at();
      void scope.drain().then(() => {
        drained = true;
        over = true;
        drainedAt = at() - began;
      });
      continue;
    }
    if (ms > ACTIVE_MS) continue;
    if (phase === "none" && shot.phase === "idle" && rnd.chance(0.05)) runtime.ask(CHOICE);
    else if ((phase === "noCall" || phase === "refused") && rnd.chance(0.05)) rnd.chance(0.5) ? runtime.dismiss() : runtime.ask(CHOICE);
    else if (phase === "notSent" && rnd.chance(0.05)) rnd.chance(0.5) ? runtime.retry() : runtime.dismiss();
    else if ((phase === "sending" || phase === "unsure" || phase === "waiting" || phase === "joining") && rnd.chance(0.002)) {
      walkAway();
      runtime.cancel();
    }
    if (rnd.chance(0.003)) runtime.foreground();
    if (!calm && shot.phase === "idle" && rnd.chance(0.001)) {
      friendRingUntil = ms + rnd.between(500, 15_000);
      controller.handleEvent(ringing(incoming(clock, { id: id("call", 900_000 + ms) as never })) as never);
    }
  }

  totals.asked += rows.length;
  totals.yes += rows.filter((row) => row.acceptedAt !== null).length;
  totals.connected += connected.size;
  totals.walkedAway += left.size;
  totals.yesAfterWalkingAway += [...left].filter(([row, when]) => row.acceptedAt !== null && row.acceptedAt >= when).length;
  totals.endsByApp += rows.flatMap((row) => row.ends).filter((end) => end.by === "app").length;
  totals.endsByController += rows.flatMap((row) => row.ends).filter((end) => end.by === "controller").length;
  totals.signedOut += signOutAt === null ? 0 : 1;
  totals.yesLostNotLeft += rows.filter((row) => row.acceptedAt !== null && !left.has(row) && !connected.has(row)).length;
  const { phase } = runtime.snapshot();
  if (!["none", "noCall", "refused", "notSent"].includes(phase)) broken.push(`stuck in ${phase}`);
  if (!drained) broken.push("sign-out never ends");
  if (drainedAt > 5_100) broken.push("sign-out longer than 5 s");
  if (sentAfterClose > 0) broken.push("a request went out after the session");
  for (const row of rows) {
    if (row.ends.length > 1) broken.push("two Ends for one call");
    const gone = left.get(row);
    const inAt = connected.get(row);
    if (gone !== undefined && inAt !== undefined && inAt > gone) broken.push("joined after walking away");
    if (row.acceptedAt === null || gone !== undefined || inAt !== undefined || over) continue;
    const from = row.acceptedAt;
    const good = Array.from({ length: 300 }, (_, n) => from + n * 100).every((ms) => up(ms) && !busyAt.includes(Math.floor(ms / STEP_MS) * STEP_MS));
    if (calm) broken.push("a yes was lost with a good network");
    else if (good && row.ends.length > 0) broken.push("info: a yes ended by the app with the line up and the phone free (hangs, 503s and failed rooms possible)");
  }
  return broken;
}

it(`${RUNS} runs, ${MODE}`, async () => {
  const count: Record<string, number> = {};
  const seeds: Record<string, number[]> = {};
  for (let seed = FROM; seed < FROM + RUNS; seed += 1) {
    for (const line of new Set(await one(seed))) {
      count[line] = (count[line] ?? 0) + 1;
      seeds[line] = [...(seeds[line] ?? []), seed].slice(0, 5);
    }
  }
  process.stdout.write(`SIM ${MODE} ${RUNS} from ${FROM}: ${JSON.stringify({ totals, count, seeds })}\n`);
  expect(Object.keys(count).filter((line) => !line.startsWith("info"))).toEqual([]);
}, 1_800_000);

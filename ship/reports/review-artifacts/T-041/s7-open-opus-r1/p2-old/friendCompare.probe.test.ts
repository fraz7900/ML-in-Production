// Friends' calls: the controller of 788df73f and the one under review get the same random steps. Every request, media step,
// snapshot shown to a subscriber and state after each step must be equal. Also with a subscriber that acts inside a change.
import { ApiError } from "@app/src/api/errors";
import { RoomTokenError } from "@app/src/calls/callApi";
import { CallController as NewController, type CallControllerDeps } from "@app/src/calls/CallController";
import { CALL_B, CALL_C, CONNECTED_STATE, FakeApi, FakeClock, FakeHandle, FakeMedia, OTHER, blockEvent, callAt, callEvent, endedEvent, ringing, settle, validToken } from "@app/test-support/callFakes";
import { CALL_ID, FRIEND, FRIENDSHIP, ME } from "@app/test-support/fixtures";
import { deferred } from "@app/test-support/storageFakes";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { CallController: BaseController } = require("./baseController") as { CallController: typeof NewController };

const SEEDS = Number(process.env.SEEDS ?? 4000);
const STEPS = 45;

function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function world(Controller: typeof NewController) {
  const log: string[] = [];
  const clock = new FakeClock();
  const api = new FakeApi(log, { mode: "manual", now: clock.now });
  const media = new FakeMedia(log);
  const handles: FakeHandle[] = [];
  const blocks: ReturnType<typeof deferred<void>>[] = [];
  const deps: CallControllerDeps = {
    api, selfId: ME, now: clock.now, setTimer: clock.setTimer, media, acceptEnabled: true,
    blockPeer: (peer) => {
      log.push(`block:${peer}`);
      const wait = deferred<void>();
      blocks.push(wait);
      return wait.promise;
    },
  };
  const controller = new Controller(deps);
  let inside: { phase: string; run: () => void } | null = null;
  controller.subscribe((shown) => {
    log.push(JSON.stringify(shown));
    if (inside !== null && inside.phase === shown.phase) {
      const { run } = inside;
      inside = null;
      run();
    }
  });
  return { log, clock, api, media, handles, blocks, controller, act: (phase: string, run: () => void) => (inside = { phase, run }) };
}
type World = ReturnType<typeof world>;

const IDS = [CALL_ID, CALL_B, CALL_C];
const PHASES = ["outgoingStarting", "outgoingRinging", "incomingRinging", "accepting", "joining", "active", "ended"];
const STATES = ["ringing", "accepted", "accepted", "accepted", "declined", "expired", "cancelled", "ended"] as const;

/** One step as a function of the two worlds alike: all choices are drawn before it runs. */
function step(next: () => number, seen: Set<string>): (t: World) => void {
  const pick = <T,>(items: readonly T[]): T => items[Math.floor(next() * items.length)] as T;
  const kind = pick(["start", "ring", "ring", "accept", "accept", "hangUp", "dismiss", "reply", "reply", "reply", "reply", "token", "token", "askToken", "join", "join", "join", "change", "event", "block", "blockPeer", "clock", "clock", "refresh", "inside", "destroy", "blockReply"]);
  const [a, b, c, d] = [next(), next(), next(), next()];
  const id = b < 0.7 ? IDS[0]! : pick(IDS);
  seen.add(kind);
  const at = <T,>(list: readonly T[], from: number): T | undefined => (from < 0.75 ? list.at(-1) : list[Math.floor(b * list.length)]);
  switch (kind) {
    case "start": return (t) => t.controller.start(FRIENDSHIP, FRIEND);
    case "ring": return (t) => t.controller.handleEvent(ringing(callAt(t.clock, { id: id as never, caller: (a < 0.8 ? FRIEND : OTHER) as never, callee: ME as never }, c < 0.9 ? 60_000 : 1)));
    case "accept": return (t) => t.controller.accept(t.controller.snapshot().gen, t.controller.snapshot().callId);
    case "hangUp": return (t) => (a < 0.35 ? t.controller.hangUp(t.controller.snapshot().gen, t.controller.snapshot().callId) : undefined);
    case "dismiss": return (t) => t.controller.dismiss(t.controller.snapshot().gen);
    case "reply": {
      const state = pick(STATES);
      const marker = c < 0.7 ? true : c < 0.85 ? false : undefined;
      const wrong = d < 0.05;
      const failure = d > 0.85 ? pick([new ApiError("conflict", 409), new ApiError("internal", 503), new ApiError("network", 0), new ApiError("not_friends", 403)]) : null;
      return (t) => {
        const request = at(t.api.requests, a);
        if (request === undefined) return;
        if (failure !== null) return request.reject(failure);
        const outgoing = request.op === "create" || t.controller.snapshot().role === "caller";
        const callId = request.op === "create" ? id : (request.args[0] as string);
        const people = outgoing ? { caller: ME, callee: FRIEND } : { caller: FRIEND, callee: ME };
        request.resolve({ call: callAt(t.clock, { id: callId as never, ...(people as object), state, ...(wrong ? { caller: OTHER as never } : {}) }), acceptedByThisSession: state === "accepted" ? marker : undefined });
      };
    }
    case "askToken": return (t) => {
      const join = t.media.joins.at(-1);
      if (join !== undefined) void join.token().catch(join.reject);
    };
    case "token": {
      const failure = a < 0.6 ? pick([[403, null], [503, null], [429, 2], [429, null], [400, null]] as const) : null;
      return (t) => {
        const request = t.api.tokenRequests.at(-1);
        if (failure === null) request?.resolve(validToken(t.clock.now()));
        else request?.reject(new RoomTokenError("http", failure[0], null, failure[1]));
      };
    }
    case "join": return (t) => {
      const join = at(t.media.joins, a);
      if (join === undefined) return;
      if (c > 0.88) return join.reject(new Error("native"));
      const handle = new FakeHandle({ ...CONNECTED_STATE, roomConnected: d < 0.85, peerPresent: d < 0.5 });
      t.handles.push(handle);
      join.resolve(handle);
    };
    case "change": return (t) => at(t.handles, a)?.[c < 0.8 ? "change" : "setSilently"]({ ...CONNECTED_STATE, roomConnected: d < 0.8, peerPresent: b < 0.5 });
    case "event": {
      const type = pick(["call.accepted", "call.accepted", "call.declined", "call.expired", "call.cancelled", "ended"] as const);
      return (t) => t.controller.handleEvent(type === "ended" ? endedEvent(id) : callEvent(type, id));
    }
    case "block": return (t) => (a < 0.4 ? t.controller.handleEvent(blockEvent(c < 0.8 ? FRIEND : OTHER)) : undefined);
    case "blockPeer": return (t) => (a < 0.3 ? void t.controller.blockPeer(c < 0.8 ? FRIEND : OTHER) : undefined);
    case "blockReply": return (t) => (c < 0.5 ? t.blocks.at(-1)?.resolve() : t.blocks.at(-1)?.reject(new Error("no")));
    case "clock": {
      const ms = pick([1, 500, 2_000, 5_000, 10_000, 25_000, 60_000]);
      return (t) => t.clock[a < 0.8 ? "advance" : "skip"](ms);
    }
    case "refresh": return (t) => t.controller.refresh();
    case "inside": {
      const phase = pick(PHASES);
      const what = pick(["hangUp", "block", "destroy", "ended", "ring", "lose"] as const);
      return (t) => t.act(phase, () => {
        const shown = t.controller.snapshot();
        if (what === "hangUp") t.controller.hangUp(shown.gen, shown.callId);
        else if (what === "block") void t.controller.blockPeer(FRIEND);
        else if (what === "destroy") t.controller.destroy();
        else if (what === "ended") t.controller.handleEvent(endedEvent());
        else if (what === "ring") t.controller.handleEvent(ringing(callAt(t.clock, { id: CALL_C as never, caller: FRIEND as never, callee: ME as never })));
        else t.handles.at(-1)?.setSilently({ ...CONNECTED_STATE, roomConnected: false });
      });
    }
    default: return (t) => (a < 0.1 ? t.controller.destroy() : undefined);
  }
}

it(`friends' calls: ${SEEDS} random runs, the same requests, screens and media steps as before both slices`, async () => {
  const seen = new Set<string>();
  const phases = new Map<string, number>();
  let requests = 0;
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const next = random(seed);
    const [before, after] = [world(BaseController), world(NewController)];
    for (let index = 0; index < STEPS; index += 1) {
      const run = step(next, seen);
      run(before);
      run(after);
      await settle();
      await settle();
      const [x, y] = [before.controller.snapshot(), after.controller.snapshot()];
      phases.set(`${y.phase}:${y.endedReason}`, (phases.get(`${y.phase}:${y.endedReason}`) ?? 0) + 1);
      if (JSON.stringify([x, before.log, before.clock.pendingTimers(), before.handles.map((h) => h.released)]) !== JSON.stringify([y, after.log, after.clock.pendingTimers(), after.handles.map((h) => h.released)])) {
        const first = before.log.findIndex((line, at) => line !== after.log[at]);
        throw new Error(`seed ${seed} step ${index}: ${JSON.stringify(x)} / ${JSON.stringify(y)}\nlog ${first}: ${before.log[first]} / ${after.log[first]}`);
      }
    }
    requests += after.api.requests.length;
  }
  process.stdout.write(`COMPARED ${requests} requests; ${JSON.stringify(Object.fromEntries([...phases].sort()))}\n`);
  expect(seen.size).toBe(18); // every kind of step came up
  expect(BaseController).not.toBe(NewController);
}, 600_000);

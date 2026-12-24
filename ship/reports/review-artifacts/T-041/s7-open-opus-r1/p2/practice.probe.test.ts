// The practice join with the app's own media adapter, audio queue and runtime; room, audio bridge and microphone are fakes.
import { RoomTokenError, type CallApi, type PracticeCallApi, type PracticeCallView, type RoomToken } from "@app/src/calls/callApi";
import { PRACTICE_JOIN_LIMIT_MS } from "@app/src/calls/CallController";
import { createAudioQueue } from "@app/src/calls/audioQueue";
import { createCallRuntime } from "@app/src/calls/callRuntime";
import { EventBus } from "@app/src/events/bus";
import { FakeClock, OTHER, blockEvent, callAt, endedEvent, ringing, validToken } from "@app/test-support/callFakes";
import { CALL_ID, FRIEND, ME } from "@app/test-support/fixtures";
import { FakeAudioBridge, FakeCapture, FakeRoom, STARTED, flush } from "@app/test-support/mediaFakes";
import { deferred } from "@app/test-support/storageFakes";

const REQUEST_ID = `treq_${"T".repeat(22)}`;
const CALL = {
  id: CALL_ID, kind: "practice", requestId: REQUEST_ID, caller: FRIEND, callee: ME, language: "ur",
  state: "accepted", createdAt: "2026-12-16T12:00:00.000Z", endsAt: "2026-12-16T12:30:00.000Z",
} as PracticeCallView["call"];

function world(options: { holdAudio?: boolean; refuseTransfer?: boolean } = {}) {
  const clock = new FakeClock();
  const log: string[] = [];
  const rooms: FakeRoom[] = [];
  const bridge = new FakeAudioBridge(log);
  const audio = deferred<typeof STARTED>();
  if (options.holdAudio === true) bridge.start = () => (log.push("audio:start"), audio.promise);
  const capture = new FakeCapture(log);
  const tokens: { wait: ReturnType<typeof deferred<RoomToken>>; signal: AbortSignal | undefined }[] = [];
  const reads: ReturnType<typeof deferred<PracticeCallView>>[] = [];
  const friend: string[] = [];
  const words: string[] = [];
  const bus = new EventBus();
  const refuse = (name: string) => (id: string, action?: string) => {
    friend.push(`${name}:${action ?? ""}:${id}`);
    return Promise.reject(new Error("friend"));
  };
  const api = {
    createCall: refuse("create"), getCall: refuse("get"), act: refuse("act"),
    fetchRoomToken: (_id: string, signal?: AbortSignal) => {
      const wait = deferred<RoomToken>();
      tokens.push({ wait, signal });
      return wait.promise;
    },
  } as unknown as CallApi;
  const practiceApi: PracticeCallApi = {
    accept: () => Promise.reject(new Error("not here")),
    get: () => {
      const wait = deferred<PracticeCallView>();
      reads.push(wait);
      return wait.promise;
    },
    end: () => {
      log.push("END");
      words.push("END");
      return Promise.reject(new Error("503"));
    },
  };
  const runtime = createCallRuntime({
    api, practiceApi, bus: bus as never, selfId: ME, environment: "test", now: clock.now, setTimer: clock.setTimer,
    blockPeer: () => Promise.reject(new Error("no answer")), captureEnabled: true, acceptEnabled: true,
    native: {
      audio: { ...createAudioQueue(bridge), ...(options.refuseTransfer === true ? { transfer: () => null } : {}) }, capture, guard: { isInstalled: () => true, protect: () => undefined }, sdk: { setLogLevel: () => undefined },
      createRoom: () => {
        const room = new FakeRoom(log);
        room.holdConnect = true;
        rooms.push(room);
        return room;
      },
    } as never,
  });
  const { controller } = runtime;
  const join = (extra: { onConnected?: () => void; onOver?: (blocked: boolean) => void } = {}) =>
    controller.joinPractice({
      call: CALL, request: { id: REQUEST_ID, requester: FRIEND, recipient: ME }, peerName: "sam",
      onConnected: () => (words.push("connected"), extra.onConnected?.()),
      onOver: (blocked) => (words.push(`over:${blocked}`), extra.onOver?.(blocked)),
    });
  const token = async () => {
    tokens.at(-1)!.wait.resolve(validToken(clock.now()));
    await flush();
  };
  const connect = async () => {
    rooms.at(-1)!.pendingConnect!.resolve();
    await flush();
  };
  /** Nothing of ours is left: no room, no live microphone, native sound stopped. */
  const quiet = () => ({ rooms: rooms.filter((room) => room.connected).length, live: capture.tracks.filter((track) => track.live).length, sound: log.filter((l) => l.startsWith("audio:start")).length - log.filter((l) => l === "audio:stop").length });
  return { clock, log, rooms, bridge, audio, capture, tokens, reads, friend, words, bus, runtime, controller, join, token, connect, quiet };
}
type World = ReturnType<typeof world>;
const QUIET = { rooms: 0, live: 0, sound: 0 };

describe("sound, room, token and microphone after over", () => {
  it("the limit while the sound start hangs; the start answers later", async () => {
    const t = world({ holdAudio: true });
    t.join();
    await flush();
    t.clock.advance(PRACTICE_JOIN_LIMIT_MS);
    await flush();
    expect(t.words).toEqual(["END", "over:false"]);
    t.audio.resolve(STARTED);
    await flush();
    expect(t.quiet()).toEqual(QUIET);
    expect(t.tokens).toHaveLength(0);
  });

  it("the end while the token is on its way: the request is broken off, a late token is not used", async () => {
    const t = world();
    t.join();
    await flush();
    t.bus.publish(endedEvent() as never);
    expect(t.words).toEqual(["over:false"]);
    expect(t.tokens[0]!.signal!.aborted).toBe(true);
    await t.token();
    expect(t.rooms[0]!.connectCalls).toHaveLength(0);
    expect(t.quiet()).toEqual(QUIET);
  });

  const ends: [string, (t: World) => unknown, string[]][] = [
    ["the limit", (t) => t.clock.advance(PRACTICE_JOIN_LIMIT_MS), ["END", "over:false"]],
    ["the server's end", (t) => t.bus.publish(endedEvent() as never), ["over:false"]],
    ["a block from elsewhere", (t) => t.bus.publish(blockEvent(FRIEND) as never), ["over:true"]],
    ["Block pressed", (t) => t.controller.blockPeer(FRIEND), ["over:true", "END"]],
    ["taken back", (t) => t.controller.takeBackPractice(CALL_ID), ["END", "over:true"]],
    ["End call", (t) => t.controller.hangUp(t.controller.snapshot().gen, CALL_ID), ["END", "over:true"]],
    ["sign-out", (t) => t.runtime.finish(), ["END", "over:true"]],
    ["a 401", (t) => t.runtime.close(), ["over:false"]],
  ];
  it.each(ends)("%s while the room connects; the room connects later", async (_name, end, words) => {
    const t = world();
    t.join();
    await flush();
    await t.token();
    void end(t);
    await flush();
    await t.connect();
    expect(t.words).toEqual(words);
    expect(t.quiet()).toEqual(QUIET);
    expect(t.capture.permissionRequests).toBe(0);
  });

  it.each(ends)("%s in the same turn as the connection, the connection first", async (_name, end) => {
    const t = world();
    t.join();
    await flush();
    await t.token();
    t.rooms[0]!.pendingConnect!.resolve();
    void end(t); // the connection is there, but the app has not heard it yet
    await flush();
    expect(t.words.filter((word) => word !== "END")).toHaveLength(1);
    expect(t.words).not.toContain("connected");
    expect(t.quiet()).toEqual(QUIET);
  });

  it.each(ends.slice(1).filter(([name]) => name !== "taken back" && name !== "Block pressed"))("%s after connected: no second word, all is quiet", async (_name, end, words) => {
    const t = world();
    t.join();
    await flush();
    await t.token();
    await t.connect();
    expect(t.quiet()).toEqual({ rooms: 1, live: 1, sound: 1 });
    void end(t);
    await flush();
    expect(t.words).toEqual(["connected", ...words.filter((word) => word === "END")]);
    expect(t.quiet()).toEqual(QUIET);
  });
});

describe("inside a word", () => {
  it("End call inside connected: one End, no second word, quiet", async () => {
    const t = world();
    t.join({ onConnected: () => t.controller.hangUp(t.controller.snapshot().gen, CALL_ID) });
    await flush();
    await t.token();
    await t.connect();
    expect(t.words).toEqual(["connected", "END"]);
    expect(t.quiet()).toEqual(QUIET);
  });

  it("what is already stopped when over is heard", async () => {
    const t = world();
    let at: unknown = null;
    t.join({ onOver: () => (at = [t.quiet().rooms, t.quiet().live, t.controller.snapshot().phase]) });
    await flush();
    await t.token();
    t.bus.publish(endedEvent() as never);
    expect(at).toEqual([0, 0, "idle"]);
  });
});

describe("the room is lost between connected and the word", () => {
  it("the sound cannot be handed on: does a call screen stay?", async () => {
    // a refused hand-over is reported as a disconnect from inside beginCapture, before `connected` is told
    const t = world({ refuseTransfer: true });
    t.join();
    await flush();
    await t.token();
    await t.connect();
    const shown = t.controller.snapshot();
    process.stdout.write(`HANDOVER REFUSED: ${JSON.stringify(t.words)} ${shown.phase} ${shown.endedReason} overlay ${shown.overlay}\n`);
    expect(t.words).toEqual(["END", "over:false"]);
    expect(t.quiet()).toEqual(QUIET);
  });
});

describe("the 20 s and the clock", () => {
  it.each([
    ["the timer fires 1 ms early by the clock", -1],
    ["the clock was set back by 5 s", -5_000],
  ])("%s: is the join still given up?", async (_name, back) => {
    const t = world({ holdAudio: true });
    t.join();
    await flush();
    t.clock.skip(back);
    // the phone's timers run by elapsed time: the 20 s timer is due after 20 s, whatever the clock says
    t.clock.skip(PRACTICE_JOIN_LIMIT_MS);
    const own = t.clock as unknown as { timers: { at: number; run: () => void }[] };
    const due = own.timers;
    own.timers = []; // a timer fires once
    for (const timer of due) timer.run();
    await flush();
    process.stdout.write(`CLOCK ${back}: ${JSON.stringify(t.words)} phase ${t.controller.snapshot().phase}\n`);
    t.clock.advance(60_000);
    await flush();
    process.stdout.write(`CLOCK ${back}, a minute later: ${JSON.stringify(t.words)} phase ${t.controller.snapshot().phase}\n`);
  });
});

describe("others", () => {
  it("a friend who rings during the join is declined as in any call; the join goes on; nothing is sent for it twice", async () => {
    const t = world();
    t.join();
    await flush();
    t.bus.publish(ringing(callAt(t.clock, { id: `call_${"R".repeat(22)}` as never, caller: OTHER as never, callee: ME as never })) as never);
    expect(t.friend).toEqual([`act:decline:call_${"R".repeat(22)}`]);
    expect(t.controller.snapshot().phase).toBe("joining");
  });

  it("nothing is logged, and the name is gone after Close and sign-out", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((method) => jest.spyOn(console, method));
    const t = world();
    t.join();
    await flush();
    await t.token();
    await t.connect();
    t.controller.hangUp(t.controller.snapshot().gen, CALL_ID);
    expect(t.runtime.peerName(t.controller.snapshot(), undefined)).toBe("sam");
    t.controller.dismiss(t.controller.snapshot().gen);
    expect(t.runtime.peerName(t.controller.snapshot(), undefined)).toBeNull();
    expect(JSON.stringify(t.controller.snapshot())).not.toContain("sam");
    t.join();
    await t.runtime.finish();
    expect(JSON.stringify(t.controller.snapshot())).not.toContain("sam");
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it("a name goes with a join that left no screen", async () => {
    const t = world();
    t.join();
    t.bus.publish(endedEvent() as never);
    expect(t.runtime.peerName(t.controller.snapshot(), undefined)).toBeNull();
  });

  it("a rate-limited token: over, one End, no screen", async () => {
    const t = world();
    t.join();
    await flush();
    t.tokens[0]!.wait.reject(new RoomTokenError("http", 429, null, null));
    await flush();
    expect(t.words).toEqual(["END", "over:false"]);
    expect(t.controller.snapshot().phase).toBe("idle");
    expect(t.quiet()).toEqual(QUIET);
  });
});

/** Random steps over the whole join, real media adapter. */
it("random orders: exactly one word per true, none after false, at most one End, quiet after the end", async () => {
  const seeds = Number(process.env.SEEDS ?? 3000);
  const tally = new Map<string, number>();
  for (let seed = 1; seed <= seeds; seed += 1) {
    let a = seed;
    const next = () => {
      a = (a + 0x6d2b79f5) | 0;
      let x = Math.imul(a ^ (a >>> 15), 1 | a);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
    const t = world({ holdAudio: next() < 0.2 });
    const taken = t.join();
    expect(taken).toBe(true);
    const steps: string[] = [];
    let [taking, settledTakes] = [0, 0];
    for (let index = 0; index < 14; index += 1) {
      const way = Math.floor(next() * 19);
      steps.push(String(way));
      const pending = t.tokens.at(-1);
      if (way <= 2) pending?.wait.resolve(validToken(t.clock.now()));
      else if (way === 3) pending?.wait.reject(new RoomTokenError("http", 503, null, null));
      else if (way === 4 && next() < 0.3) pending?.wait.reject(new RoomTokenError("http", 403, null, null));
      else if (way <= 7) t.rooms.at(-1)?.pendingConnect?.resolve();
      else if (way === 8 && next() < 0.3) t.rooms.at(-1)?.pendingConnect?.reject(new Error("native"));
      else if (way === 9 && next() < 0.3) t.rooms.at(-1)?.emitDisconnected();
      else if (way === 10 && next() < 0.3) t.bus.publish(endedEvent() as never);
      else if (way === 11 && next() < 0.3) t.bus.publish(blockEvent(FRIEND) as never);
      else if (way === 12 && next() < 0.3) void t.controller.blockPeer(FRIEND);
      else if (way === 13 && next() < 0.3) t.controller.hangUp(t.controller.snapshot().gen, CALL_ID);
      else if (way === 14) t.clock.advance([1, 1000, 4000, 9000, 20_000][Math.floor(next() * 5)]!);
      else if (way === 15) t.clock.skip([1, 1000, 9000, 20_000][Math.floor(next() * 4)]!);
      else if (way === 16) {
        t.controller.refresh();
        if (next() < 0.3) t.reads.at(-1)?.resolve({ call: { ...CALL, state: next() < 0.5 ? "ended" : "accepted" }, acceptedByThisSession: undefined });
      } else if (way === 17) t.audio.resolve(STARTED);
      else if (way === 18 && next() < 0.4) {
        taking += 1;
        const wasOver = t.words.some((word) => word !== "END");
        void t.controller.takeBackPractice(CALL_ID).then(() => (settledTakes += 1));
        if (wasOver && !t.words.includes("connected") && t.controller.snapshot().phase !== "idle") throw new Error("a take-back after the end made something");
      }
      if (!t.words.includes("connected") && t.controller.snapshot().phase === "ended") throw new Error(`seed ${seed}: a screen without connected`);
      if (next() < 0.6) await flush(); // else the next step comes in the same turn
    }
    if (next() < 0.5) void t.runtime.finish();
    else t.runtime.close();
    t.audio.resolve(STARTED);
    for (const { wait } of t.tokens) wait.resolve(validToken(t.clock.now()));
    await flush();
    t.rooms.at(-1)?.pendingConnect?.resolve();
    await flush();
    if (settledTakes !== taking) throw new Error(`seed ${seed}: ${settledTakes} of ${taking} take-backs settled`);
    const said = t.words.filter((word) => word !== "END");
    const ends = t.words.length - said.length;
    const label = `${said.join("+")} ends:${ends}`;
    tally.set(label, (tally.get(label) ?? 0) + 1);
    const orderOk = !t.words.includes("over:false") || ends === 0 || t.words.indexOf("END") < t.words.indexOf("over:false");
    if (said.length !== 1 || ends > 1 || !orderOk || JSON.stringify(t.quiet()) !== JSON.stringify(QUIET) || t.friend.length > 0) {
      throw new Error(`seed ${seed}: ${JSON.stringify(t.words)} ${JSON.stringify(t.quiet())} ${JSON.stringify(t.friend)} steps ${steps.join(",")}\n${t.log.join("\n")}`);
    }
  }
  process.stdout.write(`WORDS ${JSON.stringify(Object.fromEntries([...tally].sort()))}\n`);
}, 600_000);

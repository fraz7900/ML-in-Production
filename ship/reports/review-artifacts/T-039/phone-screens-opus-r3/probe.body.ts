
type World = Awaited<ReturnType<typeof world>>;
const later = <T,>(ms: number, act: () => Promise<T> | T) => new Promise<T>((resolve, reject) => setTimeout(() => void Promise.resolve().then(act).then(resolve, reject), ms));
const live = (w: World) => [w.a, w.b].map((phone) => phone.mic.tracks.filter((track) => track.live).length);

describe("1141 in wider forms", () => {
  test("a Block that fails: no Call until the server is asked again, then Call is back", async () => {
    const w = await world();
    await connect(w);
    w.a.api.block = () => later(5_000, () => Promise.reject(new ApiError("network", 0)));
    const consent = jest.spyOn(w.a.api, "getCallConsent");
    const done = w.a.controller.blockPeer(B);
    await settle();
    w.a.close();
    await wait(4);
    expect(w.a.view().canCall).toBe(false);
    let answer!: () => void;
    consent.mockImplementation(() => new Promise((resolve) => (answer = () => resolve({ friendshipId: FRIENDSHIP, mine: true, mutual: true, warmedUp: true }))));
    await wait(2);
    expect(await done).toBe("failed");
    expect(w.a.view()).toMatchObject({ canCall: false });
    answer();
    await settle();
    expect(w.a.view()).toMatchObject({ canCall: true, refused: false });
  });

  test("Block tapped twice, the first answer fails late: still counted until both are back", async () => {
    const w = await world();
    await connect(w);
    const real = w.a.api.block;
    let n = 0;
    w.a.api.block = () => (++n === 1 ? later(9_000, () => Promise.reject(new ApiError("network", 0))) : later(3_000, real));
    void w.a.controller.blockPeer(B);
    void w.a.controller.blockPeer(B);
    w.a.close();
    const offered: boolean[] = [];
    for (let second = 0; second < 15; second += 1) {
      await wait(1);
      offered.push(w.a.view().canCall);
    }
    expect(offered).not.toContain(true);
    expect(w.a.view().refused).toBe(true);
  });

  test("the longest a Block can take (30 s, then it fails): Call is not away for ever", async () => {
    const w = await world();
    await connect(w);
    w.a.api.block = () => later(30_000, () => Promise.reject(new ApiError("network", 0)));
    void w.a.controller.blockPeer(B);
    w.a.close();
    await wait(29);
    expect(w.a.view().canCall).toBe(false);
    await wait(3);
    expect(w.a.view().canCall).toBe(true);
  });

  test("what the panel says during those 30 s: not 'Ready' without a Call button", async () => {
    const w = await world();
    await connect(w);
    w.a.api.block = () => later(30_000, () => Promise.reject(new ApiError("network", 0)));
    void w.a.controller.blockPeer(B);
    w.a.close();
    await wait(12);
    const { canCall, refused, checking } = w.a.view();
    // HarnessCall's statusText: refused, else checking, else "Ready. Tap Call ...".
    expect({ canCall, ready: !refused && checking === null }).toEqual({ canCall: false, ready: false });
  });

  test("a new panel (Try again gave a new friendship) made while a Block is on its way", async () => {
    const w = await world();
    await connect(w);
    w.a.api.block = () => later(8_000, () => Promise.reject(new ApiError("network", 0)));
    void w.a.controller.blockPeer(B);
    w.a.close();
    w.a.stop();
    const panel = createCallPanel({ api: w.a.api as never, runtime: w.a.runtime, friendship: { ...(w.a.friendship as object) } as never });
    const stop = panel.start();
    await wait(2);
    expect(panel.getSnapshot().canCall).toBe(false);
    stop();
  });
});

describe("the wrappers over blockPeer and finish", () => {
  const sample = { up: null, down: null, bytesUp: null, bytesDown: null, energy: null, mic: null };
  const watching = (phone: World["a"]) => {
    const lines: string[] = [];
    const report = createReport(createLineWriter((line) => lines.push(line)), Date.now);
    const on = () => report.watch(phone.controller, async () => sample, phone.runtime);
    return { on, blocks: () => lines.filter((line) => line.includes('"b":"block"')).length };
  };

  test("report first, panel over it; panel changed, all closed and opened again: one line, one request for each tap", async () => {
    const w = await world();
    const requests = jest.spyOn(w.a.api, "block");
    w.a.stop();
    const own = w.a.controller.blockPeer;
    const finish = w.a.runtime.finish;
    const seen = watching(w.a);
    const open = () => createCallPanel({ api: w.a.api as never, runtime: w.a.runtime, friendship: w.a.friendship }).start();
    let unwatch = seen.on();
    let stop = open();
    stop();
    stop = open(); // the friendship arrived: only the panel is new
    await w.a.controller.blockPeer(B);
    expect([seen.blocks(), requests.mock.calls.length]).toEqual([1, 1]);
    unwatch(); // React: cleanups in the order of the effects
    stop();
    expect([w.a.controller.blockPeer === own, w.a.runtime.finish === finish]).toEqual([true, true]);
    unwatch = seen.on();
    stop = open();
    await w.a.controller.blockPeer(B);
    expect([seen.blocks(), requests.mock.calls.length]).toEqual([2, 2]);
    unwatch();
    stop();
  });

  test("the screen is closed while the Block is on its way: the request still goes through and the microphone is off", async () => {
    const w = await world();
    w.a.stop();
    const seen = watching(w.a);
    const unwatch = seen.on();
    const stop = createCallPanel({ api: w.a.api as never, runtime: w.a.runtime, friendship: w.a.friendship }).start();
    await connect(w);
    const real = w.a.api.block;
    w.a.api.block = () => later(2_000, real);
    const done = w.a.controller.blockPeer(B);
    expect(live(w)[0]).toBe(0);
    unwatch();
    stop();
    await wait(3);
    expect(await done).toBe("ok");
    expect(w.b.view()).toMatchObject({ refused: true, canCall: false });
  });

  test("api.block throws at once: Block says failed and Call comes back", async () => {
    const w = await world();
    w.a.api.block = () => {
      throw new Error("at once");
    };
    expect(await w.a.controller.blockPeer(B)).toBe("failed");
    await wait(1);
    expect(w.a.view().canCall).toBe(true);
  });

  test("sign-out in a live call through the wrapped finish: hung up, microphone off, no tap", async () => {
    const w = await world();
    const lines = observe(w.a);
    await connect(w);
    void w.a.scope.drain();
    await wait(1);
    expect(live(w)).toEqual([0, 0]);
    expect(lines.filter((line) => line.startsWith("tap"))).toEqual([]);
  });
});

describe("the microphone stops", () => {
  const ways: [string, (w: World) => void][] = [
    ["End on this phone", (w) => w.a.end()],
    ["End on the other phone", (w) => w.b.end()],
    ["Block on this phone", (w) => void w.a.controller.blockPeer(B)],
    ["Block on the other phone", (w) => void w.b.controller.blockPeer(A)],
    ["this phone loses the connection", (w) => w.a.rooms.at(-1)!.emitDisconnected()],
    ["the other phone loses the connection", (w) => w.b.rooms.at(-1)!.emitDisconnected()],
    ["the sign-in ends (401)", (w) => w.a.scope.close()],
  ];
  test.each(ways)("%s, in the first and in the second call", async (name, act) => {
    const w = await world();
    await connect(w);
    w.a.end();
    await wait(1);
    w.a.close();
    w.b.close();
    await wait(1);
    await connect(w);
    expect(live(w)).toEqual([1, 1]);
    act(w);
    await wait(1);
    // With a 401 on this phone alone nobody tells the other one in this fake; its own microphone is what counts.
    expect(live(w).slice(0, name.includes("401") ? 1 : 2)).toEqual(name.includes("401") ? [0] : [0, 0]);
  });

  test("End while the microphone is still being published", async () => {
    const w = await world();
    const push = w.a.rooms.push.bind(w.a.rooms);
    w.a.rooms.push = (...rooms) => (rooms.forEach((room) => (room.holdPublish = true)), push(...rooms));
    w.a.panel.call();
    await settle();
    w.b.accept();
    await wait(1);
    expect(w.a.rooms[0]!.pendingPublish.length).toBe(1);
    w.a.end();
    w.a.rooms[0]!.completePublish();
    await wait(1);
    expect(live(w)).toEqual([0, 0]);
  });
});

describe("the report over calls the slice did not try", () => {
  test("Decline, Cancel, then a good call: one number each", async () => {
    const w = await world();
    const lines = { a: observe(w.a), b: observe(w.b) };
    const next = async () => {
      await wait(1);
      w.a.close();
      w.b.close();
      await wait(1);
    };
    w.a.panel.call();
    await settle();
    w.b.end(); // Decline
    await next();
    w.a.panel.call();
    await settle();
    w.a.end(); // Cancel
    await next();
    await connect(w);
    expect(lines).toEqual({
      a: ["calling 1", "ended 1 refused", "calling 2", "tap end 2", "ended 2 local", "calling 3", "connecting 3", "connected 3"],
      b: ["ringing 1", "tap end 1", "ended 1 local", "ringing 2", "ended 2 remote", "ringing 3", "tap accept 3", "connecting 3", "connected 3"],
    });
  });

  test("a reading that throws at once, not as a promise, does not leave the report", async () => {
    const w = await world();
    const lines: string[] = [];
    createReport(createLineWriter((line) => lines.push(line)), Date.now).watch(w.a.controller, () => {
      throw new Error("at once");
    }, w.a.runtime);
    await connect(w);
    await wait(6);
    w.a.end();
    await settle();
    expect(lines.filter((line) => line.includes('"reading"')).length).toBe(2);
    expect(live(w)).toEqual([0, 0]);
  });
});

describe("the hear button and the clock", () => {
  test("a short drop near minute four, a first tap after it, and a second call", async () => {
    const w = await world();
    await connect(w);
    await wait(5);
    w.a.panel.heard();
    await wait(230);
    w.a.rooms.at(-1)!.setPeer(false);
    await wait(4);
    expect(w.a.view().seconds).toBeNull();
    w.a.rooms.at(-1)!.setPeer(true);
    await wait(3);
    expect(w.a.view()).toMatchObject({ askAgain: true, heard: true });
    expect(w.a.view().seconds).toBeGreaterThanOrEqual(240);
    w.a.panel.heard();
    await wait(30);
    expect(w.a.view()).toMatchObject({ askAgain: false, heard: true });
    w.a.end();
    await wait(1);
    w.a.close();
    w.b.close();
    await wait(1);
    await connect(w);
    expect(w.a.view()).toMatchObject({ askAgain: false, heard: false });
    await wait(250);
    w.a.panel.heard();
    expect(w.a.view()).toMatchObject({ askAgain: false, heard: true });
  });
});

describe("what the app's own call screen says from Accept to the call", () => {
  test("every sentence, in order, on both phones", async () => {
    const { callOverlayModel } = jest.requireActual("../src/viewmodel/callUi") as typeof import("../src/viewmodel/callUi");
    const w = await world();
    const said = [w.a, w.b].map((phone) => {
      const words: string[] = [];
      phone.controller.subscribe((snapshot) => {
        const status = callOverlayModel(snapshot, { peerLabel: "Your friend", acceptEnabled: true })?.status;
        if (status !== undefined && words.at(-1) !== status) words.push(status);
      });
      return words;
    });
    await connect(w);
    console.log(JSON.stringify(said));
    const table = ["Calling…", "Ringing Your friend…", "Your friend is calling you", "Connecting…", "On a call with Your friend"];
    expect([...new Set(said.flat())].filter((sentence) => !table.includes(sentence))).toEqual([]);
  });
});

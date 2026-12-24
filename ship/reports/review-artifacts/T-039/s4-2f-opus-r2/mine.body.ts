
const OTHER = "usr_other";
const applied = (token: AccountId, accountId: string) => mockSockets.get(token)?.({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", type: "block.applied", accountId } as never);
const real = (fetchImpl: () => Promise<unknown>) => new ApiClient({ baseUrl: "http://127.0.0.1:3000", getToken: () => "test", fetchImpl: fetchImpl as unknown as typeof fetch });
const boxOf = (phone: World["a"]) => safetyOutboxFor(phone.scope)!.getSnapshot().map((person) => person.requests.map((request) => request.kind).join("+"));

test("1543 neighbour: a Block of another account made on THIS phone that succeeds", async () => {
  const { a } = await world();
  const apply = a.api.block;
  a.api.block = async () => undefined; // the server accepts it; nothing changes for this pair
  await a.runtime.controller.blockPeer(OTHER);
  a.api.block = apply;
  await wait(5);
  expect([a.words(), a.button()]).toEqual([[READY_TEXT], "Call"]);
});

test("1543 neighbour: a Block of another account that fails", async () => {
  const { a } = await world();
  a.api.block = async () => { throw new ApiError("network", 0); };
  await a.runtime.controller.blockPeer(OTHER);
  await wait(5);
  expect([a.words(), a.button()]).toEqual([[READY_TEXT], "Call"]);
});

test("wrap: api.block is the same function after every kind of end, and only the pair's request is caught", async () => {
  const w = await world();
  const { a } = w;
  await connect(w);
  for (const failure of [null, new ApiError("rate_limited", 429), new ApiError("network", 0), new Error("x")]) {
    const mine = jest.fn(async () => { if (failure !== null) throw failure; });
    a.api.block = mine as never;
    const pending = a.runtime.controller.blockPeer(B);
    expect(a.api.block).toBe(mine); // already in the same turn
    expect(mine).toHaveBeenCalledWith({ accountId: B });
    expect(await pending).toBe(failure === null ? "ok" : "failed");
    expect(mine).toHaveBeenCalledTimes(1);
  }
});

test("wrap: a request that throws at once, a controller that throws at once, a destroyed controller", async () => {
  const w = await world();
  const { a } = w;
  await connect(w);
  const mine = jest.fn(() => { throw new Error("at once"); });
  a.api.block = mine as never;
  await expect(a.runtime.controller.blockPeer(B)).resolves.toBe("failed");
  expect(a.api.block).toBe(mine);
  expect(a.mic.tracks[0]!.live).toBe(false);
  a.scope.close();
  const send = jest.fn(async () => undefined);
  a.api.block = send as never;
  await expect(a.runtime.controller.blockPeer(B)).resolves.toBe("failed");
  expect([a.api.block === (send as never), send.mock.calls.length]).toEqual([true, 0]);
});

test("wrap: with the real client the prototype's method still works afterwards, with its token and lateSuccess", async () => {
  const w = await world();
  const { a } = w;
  await connect(w);
  let sent = 0;
  const client = real(async () => { sent += 1; return { status: 204, ok: true }; });
  const panel = createCallPanel({ api: client, runtime: a.runtime, friendship: null });
  a.unmount();
  const stop = panel.start();
  a.api.block = () => client.block({ accountId: B }); // the runtime's own route
  expect(await a.runtime.controller.blockPeer(B)).toBe("ok");
  await client.block({ accountId: B });
  stop();
  expect([sent, client.block === ApiClient.prototype.block]).toEqual([2, true]);
});

test("two Blocks at once: a refused one says nothing of the one that is still under way", async () => {
  const w = await world();
  const { a } = w;
  await connect(w);
  const [one, two] = [deferred<void>(), deferred<void>()];
  const answers = [one, two];
  a.api.block = () => answers.shift()!.promise;
  const first = a.block()(B);
  const second = a.runtime.controller.blockPeer(B);
  a.close();
  two.reject(new ApiError("rate_limited", 429));
  await second;
  await wait(4);
  expect([a.words(), a.button()]).toEqual([[BLOCKING_TEXT], undefined]);
  one.reject(new ApiError("network", 0));
  await first;
  await wait(4);
  expect([a.words(), a.button(), a.box()]).toEqual([[BLOCK_UNKNOWN_TEXT], undefined, BOX]);
});

test("refused past the 30 s: what the person sees, and that the box still offers the next step", async () => {
  const w = await world();
  const { a } = w;
  await connect(w);
  const answer = deferred<void>();
  const client = real(async () => (await answer.promise, { status: 429, ok: false, headers: new Headers(), json: async () => ({ error: "rate_limited" }), text: async () => '{"error":"rate_limited"}' }));
  a.api.block = () => client.block({ accountId: B });
  void a.block()(B);
  a.close();
  await wait(35);
  answer.resolve();
  await wait(4);
  expect([a.words(), a.button(), a.box()]).toEqual([[BLOCK_UNKNOWN_TEXT], undefined, BOX]);
});

test("the author's open case: reply lost on the call screen, Close, no event: which words, and can anything be tapped?", async () => {
  const w = await world();
  const { a } = w;
  await connect(w);
  const apply = a.api.block;
  a.api.block = async () => { await apply(); throw new ApiError("network", 0); };
  await a.block()(B);
  await settle();
  expect(a.overlay()).toBeDefined(); // the call screen itself still offers Block here
  a.close();
  await wait(15);
  expect([a.words(), a.button(), a.box()]).toEqual([[BLOCK_UNKNOWN_TEXT], undefined, ""]);
  applied(A, B);
  await settle();
  expect(a.words()).toEqual([REFUSED_TEXT]);
});

test("Block tapped again on the ended call's screen after a lost reply ends well", async () => {
  const w = await world();
  const { a } = w;
  await connect(w);
  const apply = a.api.block;
  a.api.block = async () => { throw new ApiError("network", 0); };
  await a.block()(B);
  a.api.block = apply;
  await a.block()(B);
  await settle();
  a.close();
  await wait(4);
  expect([a.words(), a.box(), a.lines.filter((line) => /block/.test(line))]).toEqual([[REFUSED_TEXT], "", ["tap block 1", "tap block 1", "blocked 1"]]);
});

test("before this phone's pairing is done (peer not known): a refused Block, then the pairing arrives", async () => {
  const w = await world();
  const { a } = w;
  a.unmount();
  const scope = a.scope;
  const outbox = safetyOutboxFor(scope)!;
  const runtime = a.runtime;
  (memoryFor(runtime, outbox) as { peer: string | null }).peer = null;
  const none = createCallPanel({ api: a.api as never, runtime, friendship: null, outbox });
  const stop = none.start();
  const { call } = { call: makeCall({ id: `${CALL_ID.slice(0, -1)}9`, caller: B, callee: A, ringExpiresAt: new Date(Date.now() + 60_000).toISOString() } as never) };
  scope.bus.publish({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", type: "call.ringing", call } as never);
  const request = { kind: "block", accountId: B } as const;
  const since = outbox.started(request);
  a.api.block = async () => { throw new ApiError("rate_limited", 429); };
  await runtime.controller.blockPeer(B);
  outbox.keep(request, null, since);
  runtime.controller.dismiss(runtime.controller.snapshot().gen);
  stop();
  a.mount();
  await wait(5);
  expect([a.words(), a.button(), a.box()]).toEqual([[READY_TEXT, BLOCK_MISSED_TEXT], "Call again", ""]);
});

test("sign-out (drain) in a call with a Block under way, then a second session: no old line in the new one, no timer left", async () => {
  const w = await world();
  const { a, b } = w;
  await connect(w);
  const answer = deferred<void>();
  a.api.block = () => answer.promise;
  const late = a.block()(B);
  const drained = a.scope.drain();
  b.scope.close();
  await settle();
  a.unmount();
  b.unmount();
  await drained;
  await settle();
  const before = a.took();
  expect(before.filter((line) => line.startsWith("ended"))).toEqual(["ended 1 local"]);
  answer.resolve();
  await late;
  await settle();
  expect(a.took()).toEqual([]);
  await wait(2);
  expect(jest.getTimerCount()).toBe(0);
});

test("teardown in a live call: one end, one last reading, no tap, no timer; the controller has its own actions again", async () => {
  for (const how of ["drain", "close", "unmount first"] as const) {
    const w = await world();
    const { a, b } = w;
    await connect(w);
    await wait(6);
    a.took();
    if (how === "unmount first") { a.unmount(); a.scope.close(); }
    else { if (how === "drain") await a.scope.drain(); else a.scope.close(); a.unmount(); }
    b.scope.close();
    b.unmount();
    await wait(3);
    expect([how, a.took(), a.mic.tracks[0]!.live]).toEqual([how, [expect.stringMatching(/^ended 1 /), "reading 1 6"], false]);
    expect([how, jest.getTimerCount(), a.runtime.controller.blockPeer === CallController.prototype.blockPeer]).toEqual([how, 0, true]);
  }
});

test("a rebuilt screen in every phase leaves one report: each line once", async () => {
  const w = await world();
  const { a } = w;
  const again = async () => { a.unmount(); a.mount(); a.unmount(); a.mount(); await settle(); };
  await again();
  a.call();
  await again();
  await settle();
  w.b.tap("accept");
  await again();
  await wait(1);
  for (const id of [A, B]) w.rooms.get(id)!.at(-1)!.setPeer(true);
  await again();
  await wait(5);
  await again();
  await a.block()(B);
  await again();
  a.close();
  await again();
  await wait(2);
  expect(a.took()).toEqual(["tap call", "calling 1", "connecting 1", "connected 1", "reading 1 5", "tap block 1", "ended 1 local", "reading 1 5", "blocked 1"]);
  expect(a.words()).toEqual([REFUSED_TEXT]);
});

test("a late last reading of the old session is the only thing that may still come, with its own call", async () => {
  const lines: string[] = [];
  const report = createReport((fields) => void lines.push(JSON.stringify(fields)), Date.now);
  const w = await world();
  const reading = deferred<never>();
  const { a } = w;
  a.unmount();
  const watchStop = report.watch(a.runtime.controller, () => reading.promise, a.runtime);
  a.mount();
  await wait(4);
  await connect(w);
  a.scope.close();
  watchStop();
  const count = lines.length;
  reading.reject(new Error("late") as never);
  await settle();
  expect(lines.slice(count).map((line) => (JSON.parse(line) as { k: string; c: number }))).toEqual([expect.objectContaining({ k: "reading", c: 1 })]);
});

test("the box's report entry survives a refused Block when an equal report was delivered earlier", async () => {
  const w = await world();
  const { a } = w;
  const outbox = safetyOutboxFor(a.scope)!;
  const report = { kind: "report", report: { targetAccountId: B, context: "call", category: "other" } } as never;
  outbox.sent(report); // the first time it arrived
  const since = outbox.started(report);
  outbox.keep(report, null, since); // the second time it failed
  expect(boxOf(a)).toEqual(["report"]);
  await connect(w);
  a.api.block = async () => { throw new ApiError("rate_limited", 429); };
  const done = a.block()(B);
  a.close();
  await done;
  await settle();
  expect(boxOf(a)).toEqual(["report"]);
});

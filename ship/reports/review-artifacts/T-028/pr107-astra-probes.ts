  // Insert inside the existing describe in consent-receipts.test.ts. Diagnostic
  // assertions apply D-116's direct-confirm expectation beyond its intended scope.
  for (const kind of ["own", "warm"] as const) {
    it("PR107 delayed " + kind + " direct-confirm probe", async () => {
      const [viewer, friend] = await Promise.all([user(), user()]);
      const id = await friendship(viewer, friend, kind === "own");
      if (kind === "warm") { await age(id); await chat(viewer, id); }
      else await put(friend, id, true);
      const stream = await watch(viewer);
      const entered = latch(), release = latch();
      const original = Delivery.prototype.event;
      vi.spyOn(Delivery.prototype, "event").mockImplementation(async function (this: Delivery, accounts, body, ...args) {
        if (accounts.includes(viewer.accountId) && body.type === "consent.updated") {
          entered.resolve();
          await release.promise;
        }
        return original.call(this, accounts, body, ...args);
      });
      let reply: CallConsentOffer | undefined;
      try {
        if (kind === "own") reply = await put(viewer, id, true);
        else await chat(friend, id);
        await entered.promise;
        const read = await get(viewer, id);
        expect(read).toMatchObject({ warmedUp: true, mine: kind === "own", mutual: kind === "own" });
        expect(await confirm(viewer, read)).toBe(1);
      } finally { release.resolve(); }
      await expect.poll(() => stream.consent().length).toBe(1);
      const frame = stream.consent()[0]!;
      if (reply) expect(frame).toEqual(reply);
      expect(frame).toMatchObject({ warmedUp: true, mine: kind === "own", mutual: kind === "own" });
      const before = await stored(viewer, id);
      const response = await post(viewer, id, frame.receipt);
      if (response.statusCode === 409) expect(await stored(viewer, id)).toEqual(before);
      expect(response.statusCode).toBe(200);
    });
  }
  it("PR107 delayed re-enable, two sockets and historical confirm", async () => {
    const { viewer, friend, id } = await setup();
    const a = await watch(viewer), b = await watch(viewer);
    const gate = gateViewer(id, viewer);
    const fence = queueFence();
    try {
      await put(friend, id, true);
      await gate.entered;
      await put(friend, id, false);
      expect(await confirm(viewer, await get(viewer, id))).toBe(3);
      await put(friend, id, true);
    } finally { gate.release(); }
    await fence(viewer);
    await expect.poll(() => [a.settings().length, b.settings().length]).toEqual([1,1]);
    expect(a.consent()).toHaveLength(2);
    expect(b.consent()).toHaveLength(2);
    const first = a.consent()[0]!;
    expect(first.mutual).toBe(true);
    await put(friend, id, false);
    expect(await confirm(viewer, first)).toBe(4);
    expect(first.receipt).not.toBe(b.consent()[0]!.receipt);
    const before = await stored(viewer, id);
    for (const item of [...a.consent(), ...b.consent()]) {
      expect((await post(viewer, id, item.receipt)).statusCode).toBe(409);
    }
    expect(await stored(viewer, id)).toEqual(before);
  });

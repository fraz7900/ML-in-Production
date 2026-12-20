  // Insert inside the existing T-028 suite, immediately before its final closing brace.
  it("1003 confirm reports internal at 500 when the rate store is unavailable", async () => {
    const { viewer, id } = await setup();
    const value = await get(viewer, id);
    const before = await stored(viewer, id);
    const { Redis } = await import("ioredis");
    vi.spyOn(Redis.prototype, "eval").mockRejectedValueOnce(new Error("test rate store unavailable"));
    const result = await post(viewer, id, value.receipt);
    expect(result.json()).toEqual({ error: "internal" });
    expect(await stored(viewer, id)).toEqual(before);
    expect(result.statusCode).toBe(500);
  });

  it("1002 queued receipt is identical and conflict leaves generation intact", async () => {
    const { viewer, friend, id } = await setup();
    const equal = await get(viewer, id);
    const stream = await watch(viewer);
    const gate = gateViewer(id, viewer);
    const seal = await import("./consent/receipts.js");
    const issue = seal.issueOffer;
    let firstReceipt: string | undefined;
    vi.spyOn(seal, "issueOffer").mockImplementation((state, account, generation) => {
      const offer = issue(state, account, generation);
      if (account === viewer.accountId && state.mutual) firstReceipt ??= offer.receipt;
      return offer;
    });
    try {
      await put(friend, id, true);
      await gate.entered;
      expect(await confirm(viewer, equal)).toBe(3);
    } finally { gate.release(); }
    if (!firstReceipt) throw new Error("No mutual issuance for viewer");
    await expect.poll(() => stream.consent().length).toBe(1);
    expect(stream.consent()[0]!.receipt === firstReceipt).toBe(true);
    const before = await stored(viewer, id);
    expect((await post(viewer, id, firstReceipt)).statusCode).toBe(409);
    expect(await stored(viewer, id)).toEqual(before);
  });

  it("1004 settings PUT rejects revision and keeps the initial pair", async () => {
    const who = await user();
    const url = "/v1/me/call-settings";
    const response = await send("PUT", url, who, { receiveCalls: false, quietHours: null, revision: 9 });
    expect(response.statusCode).toBe(400);
    expect((await send("GET", url, who)).json()).toEqual({ receiveCalls: true, quietHours: null, revision: 1 });
  });

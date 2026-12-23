  it("Astra warm-up and TTL follow the mint snapshot", async () => {
    const f = await friends();
    await suite.pool.query("UPDATE friendships SET warmed_up_at=NULL WHERE id=$1",[f.id]);
    const run = mint(f, f.a, readsToggles);
    try {
      await withinWatchdog(run.reached,"toggle read");
      await suite.pool.query("UPDATE friendships SET warmed_up_at=clock_timestamp() WHERE id=$1",[f.id]);
      await new Promise(resolve=>setTimeout(resolve,100));
      const earliest = Date.now();
      run.release();
      const offer = await run.offer;
      expect(offer.warmedUp).toBe(false);
      expect(openReceipt(offer.receipt, f.a.accountId, f.id, 1)!.expiresAt).toBeGreaterThanOrEqual(earliest+60000);
      expect((await mint(f,f.a).offer).warmedUp).toBe(true);
    } finally {
      await run.settle();
    }
  });

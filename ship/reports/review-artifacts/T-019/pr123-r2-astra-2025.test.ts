// PR #123 at 53e7fbd. Insert before the first F-T-019-2021 test in services/backend/src/sweep.test.ts.
// From projects/yaarian with shared built and local compose running, run
// npm test -w @yaarian/backend -- src/sweep.test.ts --no-file-parallelism -t '2025.*R2'
  it("F-T-019-2025 R2 reaches the 49th participant room within one default interval plus removal", async () => {
    await sql("DELETE FROM livekit_sweep_cursor");
    const worlds: World[] = [];
    for (let i = 0; i < 49; i++) worlds.push(await world());
    const w = worlds.sort((a,b) => a.id < b.id ? -1 : 1).at(-1)!;
    join(w);
    await sql("UPDATE accounts SET status='suspended' WHERE id=$1", [w.callee]);
    const slow: Media = { ...media, participants: async name => {
      if (name !== w.id) await new Promise(resolve => setTimeout(resolve, 1750));
      return media.participants(name);
    } };
    const timer = startSweep({ ...services({ LIVEKIT_INVENTORY_INTERVAL_SECONDS: 15,
      LIVEKIT_INVENTORY_ROOMS_PER_PASS: 50 }), media: slow }, {}, () => {});
    try {
      // All RPCs succeed within 2 seconds. Give even the instant removal the entire 5 s budget.
      await new Promise(resolve => setTimeout(resolve, 20100));
      expect(removed).toContain(w.identity.callee);
    } finally { await timer.close(); }
  }, 45000);

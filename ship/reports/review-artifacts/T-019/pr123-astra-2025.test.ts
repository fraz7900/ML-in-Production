// PR #123 at 0c763b6. Insert in services/backend/src/sweep.test.ts immediately before the first F-T-019-7 test.
// From projects/yaarian after npm ci --ignore-scripts and npm run build:shared, with local compose available:
// npm test -w @yaarian/backend -- src/sweep.test.ts --no-file-parallelism -t F-T-019-2025
  it("F-T-019-2025 reaches a suspended participant within one default interval plus removal", async () => {
    await sql("DELETE FROM livekit_sweep_cursor");
    const worlds: World[] = [];
    for (let i = 0; i < 17; i++) worlds.push(await world());
    const w = worlds.sort((a,b) => a.id < b.id ? -1 : 1).at(-1)!;
    join(w);
    await sql("UPDATE accounts SET status='suspended' WHERE id=$1", [w.callee]);
    const slow: Media = { ...media, participants: async name => {
      if (name !== w.id) await new Promise(resolve => setTimeout(resolve, 1300));
      return media.participants(name);
    } };
    const start = performance.now();
    const timer = startSweep({ ...services({ LIVEKIT_INVENTORY_INTERVAL_SECONDS: 15,
      LIVEKIT_INVENTORY_ROOMS_PER_PASS: 50 }), media: slow }, {}, () => {});
    try {
      // All RPCs succeed within 2 seconds. Give even the instant removal the entire 5 s budget.
      await new Promise(resolve => setTimeout(resolve, 20100));
      expect(removed).toContain(w.identity.callee);
    } finally { await timer.close(); }
  }, 45000);

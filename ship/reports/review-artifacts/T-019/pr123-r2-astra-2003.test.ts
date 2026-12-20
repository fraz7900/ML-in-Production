// PR #123 at 53e7fbd. Insert before the first F-T-019-2021 test in services/backend/src/sweep.test.ts.
// From projects/yaarian with shared built and local compose running, run
// npm test -w @yaarian/backend -- src/sweep.test.ts --no-file-parallelism -t '2003.*R2'
  it("F-T-019-2003 (R2 decision probe): one failed probe during a pass removes an eligible participant of a live call", async () => {
    const w = await world();
    join(w);
    let calls = 0;
    const flaky: Media = {
      ...media,
      rooms: async (names) => {
        calls += 1;
        // Call 1 is the listing, 2 the room_started probe, 3 and 4 bracket the listing, 5 the participant's decision probe (one RPC timeout).
        if (calls === 5) throw new Error("LiveKit RPC timeout");
        return media.rooms(names);
      },
    };
    await sweepPass({ ...services(), media: flaky });
    await drainDetached(db);
    // Intended (design 4.5 backstop for an eligible, connected participant): nobody is removed. Observed at
    // 0c763b6: the check error fails closed and the eligible callee is removed.
    expect(removed).toEqual([]);
  });

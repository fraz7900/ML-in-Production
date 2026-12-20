// PR #123 round 2 (Opus second reviewer), F-T-019-2025 (not fixed). Paste inside the describe block of
// projects/yaarian/services/backend/src/sweep.test.ts. Same model as Astra's pr123-astra-2025 (17 rooms, one RPC kind at
// 1.3 s for the other 16 rooms, every RPC under the 2 s cap, 15 s interval plus the full 5 s removal budget), but the
// slow RPC is the by-name ListRooms probe instead of ListParticipants. The room_started decisions still run one room at
// a time and each probes its room, so the suspended callee in the last room is reached only after 16 x 1.3 s = 20.8 s.
// Expected at 53e7fbd: FAIL (removed is empty at 20.1 s).

  it("F-T-019-2025 (r2) reaches a suspended participant within one interval when by-name room probes are slow", async () => {
    await sql("DELETE FROM livekit_sweep_cursor");
    const worlds: World[] = [];
    for (let i = 0; i < 17; i++) worlds.push(await world());
    const w = worlds.sort((a, b) => a.id < b.id ? -1 : 1).at(-1)!;
    join(w);
    await sql("UPDATE accounts SET status='suspended' WHERE id=$1", [w.callee]);
    const slow: Media = { ...media, rooms: async (names) => {
      if (names.length && !names.includes(w.id)) await new Promise((resolve) => setTimeout(resolve, 1300));
      return media.rooms(names);
    } };
    const timer = startSweep({ ...services({ LIVEKIT_INVENTORY_INTERVAL_SECONDS: 15,
      LIVEKIT_INVENTORY_ROOMS_PER_PASS: 50 }), media: slow }, {}, () => {});
    try {
      await new Promise((resolve) => setTimeout(resolve, 20100));
      expect(removed).toContain(w.identity.callee);
    } finally { await timer.close(); }
  }, 90000);

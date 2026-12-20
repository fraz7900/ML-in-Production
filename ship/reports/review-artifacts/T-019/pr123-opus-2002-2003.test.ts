// PR #123 (T-019 slice 1f) round 1, Opus second reviewer. Reproductions for F-T-019-2002 and F-T-019-2003 (both MINOR).
// How to run: paste both `it` blocks at the end of the first describe block ("inventory sweep") in
// projects/yaarian/services/backend/src/sweep.test.ts (they use its `media`, `services`, `world`, `join`, `sql`,
// `removed`, `rooms` and `present` helpers), then `npx vitest run src/sweep.test.ts` from services/backend.
// Both assert the intended behaviour, so both FAIL at 0c763b6.

  it("F-T-019-2002 (opus repro): a room regenerated after the listing still gets each participant decided this pass", async () => {
    const w = await world();
    join(w);
    await sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [w.callee]);
    const regenerated = `RM_${randomUUID()}`;
    let swapped = false;
    const regenerating: Media = {
      ...media,
      participants: async (room) => {
        if (!swapped) {
          // A repair replaced the room between the pass's single listing and this call (new SID, settled in the DB).
          swapped = true;
          rooms = rooms.map((entry) => (entry.name === room ? { ...entry, sid: regenerated } : entry));
          await sql("UPDATE calls SET room_sid = $2 WHERE id = $1", [w.id, regenerated]);
        }
        return media.participants(room);
      },
    };
    await sweepPass({ ...services(), media: regenerating });
    await drainDetached(db);
    // Intended: the suspended participant is removed in this pass. Observed at 0c763b6: removed is [] (the denial is
    // bound to the listed, superseded room SID, so the removal item completes without removing anyone).
    expect(removed).toEqual([w.identity.callee]);
  });

  it("F-T-019-2003 (opus repro): one failed probe during a pass removes an eligible participant of a live call", async () => {
    const w = await world();
    join(w);
    let calls = 0;
    const flaky: Media = {
      ...media,
      rooms: async (names) => {
        calls += 1;
        // Call 1 is the listing, 2 the room_started probe, 3 the participant's decision probe (one RPC timeout).
        if (calls === 3) throw new Error("LiveKit RPC timeout");
        return media.rooms(names);
      },
    };
    await sweepPass({ ...services(), media: flaky });
    await drainDetached(db);
    // Intended (design 4.5 backstop for an eligible, connected participant): nobody is removed. Observed at
    // 0c763b6: the check error fails closed and the eligible callee is removed.
    expect(removed).toEqual([]);
  });

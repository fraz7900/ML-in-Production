// PR #123 round 2 (Opus second reviewer), F-T-019-2081. Paste inside the describe block of
// projects/yaarian/services/backend/src/sweep.test.ts (uses its world/join/pending/services/media helpers).
// Expected at 53e7fbd: FAIL (two or more pending removal rows for one participant).
// At 0c763b6 the pre-check `continue` skipped a participant with a pending removal, so this held.

  it("F-T-019-2081 a sweep decision that fails closed adds no second pending removal", async () => {
    const w = await world();
    const sid = join(w);
    await sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [w.callee]);
    removeWorks = false;
    await pass();
    expect(await pending(sid)).toEqual([{ work: "remove" }]);
    // Each later pass: the listing and the observation succeed, then the decision's own probe of the room fails once
    // (named call 1: room_started probe, 2 and 3: observation, 4: the participant decision's probe).
    let named = 0;
    let blips = 0;
    const blip: Media = { ...media, rooms: async (names) => {
      if (names.length && ++named === 4) { blips += 1; throw new Error("probe blip"); }
      return media.rooms(names);
    } };
    for (let i = 0; i < 3; i++) {
      named = 0;
      await sweepPass({ ...services(), media: blip });
      await drainDetached(db);
    }
    expect(blips).toBe(3);
    // F-T-019-7: only pending removal work is deduplicated, so exactly one removal item stays pending.
    expect(await pending(sid)).toEqual([{ work: "remove" }]);
  });

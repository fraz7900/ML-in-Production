// PR #123 at 0c763b6. Insert in services/backend/src/sweep.test.ts immediately before the first F-T-019-7 test.
// From projects/yaarian after npm ci --ignore-scripts and npm run build:shared, with local compose available:
// npm test -w @yaarian/backend -- src/sweep.test.ts --no-file-parallelism -t F-T-019-2021
  it("F-T-019-2021 checks participants of the replacement generation listed by name", async () => {
    const w = await world();
    const old = rooms.map(r => ({ ...r }));
    const replacing: Media = { ...media, rooms: async names => {
      if (names.length) return media.rooms(names);
      // Between the inventory snapshot and processing, an empty room expired,
      // repair settled B, B joined, and suspension took effect.
      const sid = "RM_" + randomUUID();
      rooms = [{ name: w.id, sid, metadata: "nonceB" }];
      await sql("UPDATE calls SET room_sid=$2, room_nonce='nonceB' WHERE id=$1", [w.id, sid]);
      join(w);
      await sql("UPDATE accounts SET status='suspended' WHERE id=$1", [w.callee]);
      return old;
    } };
    await sweepPass({ ...services(), media: replacing });
    await drainDetached(db);
    expect(listed).toContain(w.id);
    expect(closed).toEqual([]);
    expect(removed).toEqual([w.identity.callee]);
  });

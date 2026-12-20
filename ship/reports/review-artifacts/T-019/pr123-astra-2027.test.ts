// PR #123 at 0c763b6. Insert in services/backend/src/sweep.test.ts immediately before the first F-T-019-7 test.
// From projects/yaarian after npm ci --ignore-scripts and npm run build:shared, with local compose available:
// npm test -w @yaarian/backend -- src/sweep.test.ts --no-file-parallelism -t F-T-019-2027
  it("F-T-019-2027 bounds pending room_started work when a named probe stays unavailable", async () => {
    const w = await world();
    const partial: Media = { ...media, rooms: async names => {
      if (names.length) throw new Error("named probe unavailable");
      return media.rooms(names);
    } };
    for (let i = 0; i < 3; i++) await sweepPass({ ...services(), media: partial });
    await drainDetached(db);
    const pendingRooms = await sql(`SELECT attempts FROM livekit_inbox WHERE state='pending'
      AND kind='room_started' AND room_sid=$1`, [w.sid]);
    expect(pendingRooms.rows).toHaveLength(1);
  });

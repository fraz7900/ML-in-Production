// PR #123 at 0c763b6. Insert in services/backend/src/sweep.test.ts immediately before the first F-T-019-7 test.
// From projects/yaarian after npm ci --ignore-scripts and npm run build:shared, with local compose available:
// npm test -w @yaarian/backend -- src/sweep.test.ts --no-file-parallelism -t F-T-019-2024
  it("F-T-019-2024 respects a two-pass cycle even when the tail room leaves", async () => {
    await sql("DELETE FROM livekit_sweep_cursor");
    const [a,b,c,d] = [await world(), await world(), await world(), await world()]
      .sort((x,y) => x.id < y.id ? -1 : 1) as [World,World,World,World];
    const incoming = rooms.find(r => r.name === a.id)!;
    rooms = rooms.filter(r => r.name !== a.id);
    join(c);
    const config = { LIVEKIT_INVENTORY_ROOMS_PER_PASS: 2 };
    await pass(config);
    expect(listed).toEqual([b.id,c.id]);
    // Three rooms throughout. The room after the cursor goes away, another opens before it.
    rooms = [...rooms.filter(r => r.name !== d.id), incoming];
    await sql("UPDATE accounts SET status='suspended' WHERE id=$1", [c.callee]);
    listed = [];
    await pass(config);
    await pass(config);
    expect(listed).toContain(c.id);
    expect(removed).toEqual([c.identity.callee]);
  });

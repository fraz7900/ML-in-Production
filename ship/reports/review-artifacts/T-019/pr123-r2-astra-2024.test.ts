// PR #123 at 53e7fbd. Insert before the first F-T-019-2021 test in services/backend/src/sweep.test.ts.
// From projects/yaarian with shared built and local compose running, run
// npm test -w @yaarian/backend -- src/sweep.test.ts --no-file-parallelism -t '2024.*R2'
  it("F-T-019-2024 R2 finishes a two-pass cycle when only part of the tail leaves", async () => {
    await sql("DELETE FROM livekit_sweep_cursor");
    const [a,b,c,d,e] = [await world(), await world(), await world(), await world(), await world()]
      .sort((x,y) => x.id < y.id ? -1 : 1) as [World,World,World,World,World];
    const incoming = rooms.find(r => r.name === a.id)!;
    rooms = rooms.filter(r => r.name !== a.id);
    join(c);
    const config = { LIVEKIT_INVENTORY_ROOMS_PER_PASS: 2 };
    await pass(config);
    expect(listed).toEqual([b.id,c.id]);
    // Four rooms throughout. The last room after the cursor goes away, another opens before it.
    rooms = [...rooms.filter(r => r.name !== e.id), incoming];
    await sql("UPDATE accounts SET status='suspended' WHERE id=$1", [c.callee]);
    listed = [];
    await pass(config);
    await pass(config);
    expect({ firstTail: listed.includes(d.id), revisited: listed.includes(c.id) }).toEqual({ firstTail: true, revisited: true });
    expect(removed).toEqual([c.identity.callee]);
  });

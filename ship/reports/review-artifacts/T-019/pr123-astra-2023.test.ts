// PR #123 at 0c763b6. Insert in services/backend/src/sweep.test.ts immediately before the first F-T-019-7 test.
// From projects/yaarian after npm ci --ignore-scripts and npm run build:shared, with local compose available:
// npm test -w @yaarian/backend -- src/sweep.test.ts --no-file-parallelism -t F-T-019-2023
  it("F-T-019-2023 still expires a call in section 2 when a removal is pending", async () => {
    const w = await world();
    const sid = join(w);
    await sql("UPDATE accounts SET status='suspended' WHERE id=$1", [w.callee]);
    removeWorks = false;
    await pass();
    expect(await pending(sid)).toEqual([{ work: "remove" }]);
    // Model crossing the hard deadline after room_started but before the participant decision.
    const crossing: Media = { ...media, participants: async name => {
      await sql("UPDATE calls SET accepted_at=clock_timestamp()-interval '2 days' WHERE id=$1", [w.id]);
      return media.participants(name);
    } };
    await sweepPass({ ...services(), media: crossing });
    await drainDetached(db);
    expect((await sql("SELECT state FROM calls WHERE id=$1", [w.id])).rows[0].state).toBe("ended");
  });

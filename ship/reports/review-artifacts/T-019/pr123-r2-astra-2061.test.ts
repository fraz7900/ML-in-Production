// PR #123 at 53e7fbd. Insert before the first F-T-019-2021 test in services/backend/src/sweep.test.ts.
// From projects/yaarian with shared built and local compose running, run
// npm test -w @yaarian/backend -- src/sweep.test.ts --no-file-parallelism -t '2061.*R2'
  it("F-T-019-2061 R2 must not duplicate removal work on a failed sweep insert", async () => {
    const w = await world();
    const sid = join(w);
    await sql("UPDATE accounts SET status='suspended' WHERE id=$1", [w.callee]);
    removeWorks = false;
    await pass();
    expect(await pending(sid)).toEqual([{ work: "remove" }]);
    await sql(`ALTER TABLE livekit_inbox ADD CONSTRAINT test_insert_fault
      CHECK (kind <> 'participant_joined' OR work <> 'check' OR room_name IS DISTINCT FROM '${w.id}') NOT VALID`);
    try {
      await pass();
      await pass();
      expect(await pending(sid)).toEqual([{ work: "remove" }]);
    } finally { await sql("ALTER TABLE livekit_inbox DROP CONSTRAINT test_insert_fault"); }
  });

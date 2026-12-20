// PR #123 at 0c763b6. Insert in services/backend/src/sweep.test.ts immediately before the first F-T-019-7 test.
// From projects/yaarian after npm ci --ignore-scripts and npm run build:shared, with local compose available:
// npm test -w @yaarian/backend -- src/sweep.test.ts --no-file-parallelism -t F-T-019-2026
  it("F-T-019-2026 fails closed if inserting an already listed participant fails", async () => {
    const w = await world();
    join(w);
    await sql("UPDATE accounts SET status='suspended' WHERE id=$1", [w.callee]);
    // A write fault limited to new participant check rows; removal and retention are available.
    await sql(`ALTER TABLE livekit_inbox ADD CONSTRAINT test_insert_fault
      CHECK (kind <> 'participant_joined' OR work <> 'check' OR room_name IS DISTINCT FROM '${w.id}') NOT VALID`);
    try {
      await sweepPass(services()).catch(() => undefined);
      await drainDetached(db);
      expect(listed).toContain(w.id);
      expect(removed).toEqual([w.identity.callee]);
    } finally { await sql("ALTER TABLE livekit_inbox DROP CONSTRAINT test_insert_fault"); }
  });

// F-T-029-1221 (Opus round-2 reviewer reproduction, PR #145 at dbb99ab). Paste into
// projects/yaarian/services/backend/src/consent-v3-delivery.test.ts directly after the "1301 never mints mutual ..." test
// (it uses that file's helpers: friends, watch, send, path, write, fence, until, suite, database, vi).
//
// Why: D-201 item 1 changed the 1301 schedule. Under D-200 the legacy OFF takes P exclusive, so it can no longer interleave
// inside the paused mint's read, and the 1301 test can no longer detect a regression of its own fix (the one-statement
// bothToggles read in consent/v3.ts). v3 writes take P shared, so they still interleave inside the mint. This test drives
// the same race through v3 writes.
//
// Evidence (data/r2opus/repro-1221.log in the review worktree, copied to pr145-r2-opus-1221.log):
//  - mutant (bothToggles split into two SELECTs): "1301 ..." PASSES (the guard is lost); this test FAILS with mutual: true.
//  - head dbb99ab (one statement): this test PASSES 3/3.
//  - The mutant also passes consent-v3-delivery (9), consent-v3-routes (17) and consent-receipts (32): no other test guards it.

  it("R2OPUS-1221 1301 via v3 writes: never mints mutual when A switches off (v3) before B switches on (v3)", async () => {
    const f = await friends();
    const a = await watch(f.a, "yaarian.v3");
    const original = database.one;
    let dispatch = false;
    let paused = false;
    let release!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    const hook = vi.spyOn(database, "one").mockImplementation(async (db, sql, args) => {
      const row = await original(db, sql, args);
      if (sql.includes("SELECT own_version::text") && !sql.includes("FOR UPDATE")) dispatch = true;
      if (dispatch && !paused && sql.includes("SELECT 1 FROM consents") && args?.[1] === f.a.accountId) {
        paused = true;
        await wait;
      }
      return row;
    });
    const has = async (who: RegisterResponse) => Boolean((await suite.pool.query(
      "SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2", [f.id, who.accountId])).rowCount);
    const pending: Array<Promise<unknown>> = [];
    try {
      expect((await send("PUT", path(f.id, 2), f.a, { friendshipId: f.id, enabled: true })).statusCode).toBe(200);
      await until(() => paused);
      pending.push(write(f, f.a, { enabled: false }));
      for (const start = Date.now(); await has(f.a); await new Promise(r => setTimeout(r, 20))) if (Date.now() - start > 4_000) throw new Error("A off not committed");
      pending.push(write(f, f.b, { enabled: true }));
      for (const start = Date.now(); !await has(f.b); await new Promise(r => setTimeout(r, 20))) if (Date.now() - start > 4_000) throw new Error("B on not committed");
      release();
      await Promise.all(pending);
    } finally {
      hook.mockRestore();
      release();
    }
    await fence(f.a, a);
    expect(a.consent().length).toBeGreaterThan(0);
    for (const frame of a.consent()) expect(frame).toMatchObject({ offer: { mutual: false } });
  });

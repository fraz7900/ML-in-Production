  // ---- Opus round-3 delta probes (T-016 fix pass 2, D-025). Inserted before the F-T-016-12 test. ----
  const R3_LOCK = "SELECT pg_advisory_lock(hashtextextended('room_send:' || $1::text, 0))";
  const R3_UNLOCK = "SELECT pg_advisory_unlock(hashtextextended('room_send:' || $1::text, 0))";
  const R3_WAITERS = `SELECT pid FROM pg_locks WHERE locktype = 'advisory' AND NOT granted
    AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`;

  it("R3-P1: a sender delayed before the fence finds the record released and sends nothing", async () => {
    const { a, b, call } = await acceptedCallWithToken(60);
    const holder = await db.pool.connect();
    const opened = vi.spyOn(media, "open");
    let request: Promise<unknown> | undefined;
    try {
      // Hold the sender's lock so the reserved sender waits before its re-read (a late-starting sender).
      await holder.query(R3_LOCK, [call.id]);
      request = Promise.resolve(token(a, call.id));
      await expect.poll(async () => (await db.pool.query(R3_WAITERS)).rowCount, { timeout: 4000 }).toBe(1);
      expect(await provisioningStates(call.id)).toEqual([{ state: "sending" }]);
      expect((await block(a, b)).statusCode).toBe(503);
      const nonce = (await db.pool.query("SELECT nonce FROM room_provisioning WHERE call_id = $1", [call.id])).rows[0].nonce;
      // The README release, taken before the sender gets the lock (same session, so the try-lock is re-entrant).
      await holder.query(OPERATOR_RELEASE, [call.id, nonce]);
      expect(await provisioningStates(call.id)).toEqual([{ state: "released" }]);
      await holder.query(R3_UNLOCK, [call.id]);
      await request;
      await retryCleanupNow(call.id);
      const result = {
        opened: opened.mock.calls.filter(([id]) => id === call.id).length,
        cleanup: await cleanupRows(call.id), states: await provisioningStates(call.id),
        rooms: (await liveKit.listRooms([call.id])).length,
      };
      console.log("R3-P1", JSON.stringify(result));
      expect(result).toEqual({ opened: 0, cleanup: 0, states: [], rooms: 0 });
    } finally {
      await holder.query("SELECT pg_advisory_unlock_all()");
      holder.release();
      opened.mockRestore();
      await request;
      await media.close(call.id, []);
    }
  }, 12000);

  it("R3-P2: a fence query error leaves a never-sent record that no pass clears", async () => {
    const { a, call } = await acceptedCallWithToken(60);
    const holder = await db.pool.connect();
    const opened = vi.spyOn(media, "open");
    let request: Promise<{ statusCode: number }> | undefined;
    try {
      await holder.query(R3_LOCK, [call.id]);
      request = Promise.resolve(token(a, call.id));
      await expect.poll(async () => (await db.pool.query(R3_WAITERS)).rowCount, { timeout: 4000 }).toBe(1);
      // Any statement error in the fence (cancel, statement_timeout, broken connection, pool timeout).
      await db.pool.query(`SELECT pg_cancel_backend(pid) FROM (${R3_WAITERS}) w`);
      const first = (await request).statusCode;
      await holder.query(R3_UNLOCK, [call.id]);
      const later: number[] = [];
      for (let i = 0; i < 3; i++) later.push((await token(a, call.id)).statusCode);
      const result = {
        first, later, opened: opened.mock.calls.filter(([id]) => id === call.id).length,
        states: await provisioningStates(call.id), rooms: (await liveKit.listRooms([call.id])).length,
      };
      console.log("R3-P2", JSON.stringify(result));
      // Documents the new failure mode: nothing was sent, yet the record is 'sending' and only an operator clears it.
      expect(result).toEqual({ first: 500, later: [503, 503, 503], opened: 0, states: [{ state: "sending" }], rooms: 0 });
    } finally {
      await holder.query("SELECT pg_advisory_unlock_all()");
      holder.release();
      opened.mockRestore();
      await request;
      await media.close(call.id, []);
    }
  }, 12000);

  it("R3-P3: the accepted-call alert is one fixed-code line with no identifiers, and is not repeated", async () => {
    const { a, call } = await acceptedCallWithToken(60);
    const fault = holdCreateRoom();
    const logs: string[] = [];
    const restarted = buildApp({ ...db, config: { ...db.config, ROOM_CLEANUP_ALERT_AGE_SECONDS: 3600,
      ROOM_CLEANUP_ALERT_ATTEMPTS: 3 }, media, maintenance: true, log: (s) => logs.push(s) });
    try {
      expect((await token(a, call.id)).statusCode).toBe(503);
      const probe = vi.spyOn(media, "probe");
      await restarted.ready();
      await db.pool.query("UPDATE calls SET room_retry_at = now() WHERE id = $1", [call.id]);
      await expect.poll(() => probe.mock.calls.filter(([id]) => id === call.id).length, { timeout: 25000 }).toBeGreaterThanOrEqual(5);
      probe.mockRestore();
      const stuck = logs.filter((line) => line.includes("room_cleanup_stuck"));
      const row = (await db.pool.query("SELECT attempts, alerted FROM room_provisioning WHERE call_id = $1", [call.id])).rows[0];
      console.log("R3-P3", JSON.stringify({ stuck, row }));
      expect(stuck).toHaveLength(1);
      expect(stuck[0]).not.toContain(call.id);
      expect(Object.keys(JSON.parse(stuck[0]!))).toHaveLength(1);
      expect(row.alerted).toBe(true);
    } finally { fault.restore(); await restarted.close(); }
  }, 40000);


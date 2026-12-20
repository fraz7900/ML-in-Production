// PR #123 D-169. Insert before the 2061 reproduction inside src/sweep.test.ts.
// npm test -w @yaarian/backend -- src/sweep.test.ts --no-file-parallelism -t 2121
  it("F-T-019-2121 late sweep insert and retry do not deadlock", async () => {
    const { removeUncheckable, retryInbox } = await import("./rooms/join-check.js");
    const w = await world();
    const participantSid = join(w);
    removeWorks = false;
    await sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [w.callee]);
    const id = "swp_ev_" + randomUUID();
    const item = { id, roomName: w.id, roomSid: w.sid, identity: w.identity.callee, participantSid };
    const intake = await db.pool.connect();
    const errors: string[] = [];
    let locked!: () => void;
    const inboxLocked = new Promise<void>(resolve => { locked = resolve; });
    let retry: Promise<void> | undefined;
    const svc = services();
    svc.pool = {
      query: db.pool.query.bind(db.pool),
      connect: async () => {
        const client = await db.pool.connect();
        return {
          release: client.release.bind(client),
          async query(text: string, args: unknown[]) {
            // Model an uncertain intake committing just before the fail-closed write.
            if (!retry && text.includes("INSERT INTO livekit_inbox") && text.includes("DO UPDATE")) {
              await intake.query("COMMIT");
              retry = retryInbox(svc);
              await Promise.race([inboxLocked, retry]);
            }
            try {
              const result = await client.query(text, args);
              if (text.includes("FROM livekit_inbox") && text.includes("state = 'pending' FOR UPDATE")) locked();
              return result;
            } catch (error) {
              errors.push((error as { code: string }).code);
              throw error;
            }
          },
        };
      },
    } as unknown as Services["pool"];
    try {
      // The sweep client saw a failed INSERT, but its server transaction can still commit.
      await intake.query("BEGIN");
      await intake.query(`INSERT INTO livekit_inbox (event_id,kind,event_created_at,room_name,room_sid,identity,participant_sid)
        VALUES ($1,'participant_joined',1,$2,$3,$4,$5)`, [id,w.id,w.sid,item.identity,participantSid]);
      await removeUncheckable(svc, item);
      await retry;
      await drainDetached(svc);
      expect(retry).toBeDefined();
      expect(errors).toEqual([]);
    } finally {
      await intake.query("ROLLBACK");
      intake.release();
    }
  }, 10000);

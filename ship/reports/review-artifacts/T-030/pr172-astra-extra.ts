  for (const change of ["block", "remove", "expire", "writer-remove"]) {
    it("Astra " + change + " committed before dispatch", async () => {
      const f = await friends();
      const a = await watch(f.a, "yaarian.v3");
      await fence(f.a, a);
      let paused = false;
      let release!: () => void;
      const wait = new Promise<void>(resolve => { release = resolve; });
      const real = Delivery.prototype.event;
      const hook = vi.spyOn(Delivery.prototype, "event").mockImplementation(async function (this: Delivery, ...args) {
        if (args[0].includes(f.a.accountId) && args[1].type === "consent.updated") {
          paused = true;
          await wait;
        }
        return real.apply(this, args);
      });
      try {
        const res = change === "writer-remove" ? await write(f, f.a) :
          await send("PUT", path(f.id, 2), f.a, { friendshipId: f.id, enabled: true });
        expect(res.statusCode).toBe(200);
        await until(() => paused);
        const applied = change === "block"
          ? await suite.pool.query("INSERT INTO blocks(blocker,target) VALUES ($1,$2)",[f.b.accountId,f.a.accountId])
          : change === "expire"
          ? await suite.pool.query("UPDATE sessions SET expires_at=clock_timestamp() WHERE account_id=$1",[f.a.accountId])
          : await suite.pool.query("UPDATE friendships SET removed_at=clock_timestamp() WHERE id=$1",[f.id]);
        expect(applied.rowCount).toBe(1);
      } finally {
        hook.mockRestore();
        release();
      }
      if (change === "expire") await until(() => a.socket.readyState === WebSocket.CLOSED);
      else await fence(f.a, a);
      expect(a.consent().map(x=>x.type)).toEqual([]);
    });
  }

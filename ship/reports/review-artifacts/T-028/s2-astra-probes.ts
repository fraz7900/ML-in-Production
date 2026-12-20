  // Insert inside the first describe in src/revision.test.ts, immediately before describe("call settings").
  // Fence the per-recipient queue with the next settings event or push job, including when no sockets remain.
  function latch() {
    let resolve!: () => void;
    const promise = new Promise<void>(done => { resolve = done; });
    return { resolve, promise };
  }

  async function gateFriend() {
    const { vi } = await import("vitest");
    const friendsModule = await import("./friends.js");
    const original = friendsModule.lockActiveFriendship;
    const start = latch();
    const wait = latch();
    const spy = vi.spyOn(friendsModule, "lockActiveFriendship").mockImplementationOnce(async (...args) => {
      start.resolve();
      await wait.promise;
      return original(...args);
    });
    return { entered: start.promise, release() { wait.resolve(); spy.mockRestore(); } };
  }

  async function observePushJob() {
    const { vi } = await import("vitest");
    const { Delivery } = await import("./delivery.js");
    const spy = vi.spyOn(Delivery.prototype, "standard");
    return async (v: User) => {
      try {
        await expect.poll(() => spy.mock.calls.some(([to, body]) =>
          to === v.accountId && body.kind === "consent.mutual")).toBe(true);
      } finally { spy.mockRestore(); }
    };
  }

  it("601 disconnect before obtaining the accounts must not advance the watermark", async () => {
    const [v, f] = await Promise.all([user(), user()]);
    const id = await warmFriends(v, f);
    const before = await put(v, id, true);
    const stream = await watch(v);
    const fence = await observePushJob();
    const gate = await gateFriend();
    try {
      await put(f, id, true);
      await gate.entered;
      await stream.close();
    } finally { gate.release(); }
    await fence(v);
    expect(stream.consent()).toEqual([]);
    await put(f, id, false);
    expect(await read(v, id)).toEqual(before);
  });

  it("602 a socket already over the send limit before enable cannot count as served", async () => {
    const [v, f] = await Promise.all([user(), user()]);
    const id = await warmFriends(v, f);
    const before = await put(v, id, true);
    const stream = await watch(v);
    const serverSocket = [...app.websocketServer.clients].at(-1)!;
    const fence = await observePushJob();
    Object.defineProperty(serverSocket, "bufferedAmount", { configurable: true, get: () => 256_001 });
    try {
      await put(f, id, true);
      await fence(v);
      expect(stream.consent()).toEqual([]);
    } finally { Reflect.deleteProperty(serverSocket, "bufferedAmount"); await stream.close(); }
    await put(f, id, false);
    expect(await read(v, id)).toEqual(before);
  });

  it("603 a queued friend job must drop an obsolete revision even if mutual again", async () => {
    const [v, f] = await Promise.all([user(), user()]);
    const id = await warmFriends(v, f);
    await put(v, id, true);
    const stream = await watch(v);
    const gate = await gateFriend();
    let off, on;
    try {
      await put(f, id, true); // queued mutual pair r4
      await gate.entered;
      off = await put(v, id, false); // served r4, different value
      on = await put(v, id, true); // served r5, mutual again
    } finally { gate.release(); }
    await settingsPut(v, { receiveCalls: false, quietHours: null });
    await expect.poll(() => stream.settings().length).toBe(1);
    await stream.close();
    expect(stream.consent()).toEqual([off, on]);
  });

  it("604 concurrent writers use distinct authenticated sessions and see every own pair", async () => {
    const { createHash, randomBytes } = await import("node:crypto");
    const [v, f] = await Promise.all([user(), user()]);
    const id = await warmFriends(v, f);
    const token = "yr1_" + randomBytes(32).toString("base64url");
    await db.pool.query("INSERT INTO sessions VALUES ($1, $2, $3)",
      [createHash("sha256").update(token).digest("hex"), v.accountId, v.expiresAt]);
    const second = RegisterResponse.parse({ ...v, sessionToken: token });
    await put(f, id, true);
    const streams = await Promise.all([watch(v), watch(second)]);
    const replies = await Promise.all([put(v, id, true), put(second, id, true)]);
    const byRevision = (a: Pair, b: Pair) => a.revision - b.revision;
    const settings = await Promise.all([v, second].map(async (who, i) =>
      CallSettings.parse((await settingsPut(who, { receiveCalls: false,
        quietHours: { startUtcMinute: i, endUtcMinute: 60 } })).json())));
    const last = await read(second, id);
    expect(replies).toEqual([last, last]);
    expect(last).toMatchObject({ revision: 3, mutual: true });
    const final = await settingsGet(v);
    expect(final.revision).toBe(3);
    expect(settings.find(s => s.revision === 3)).toEqual(final);
    for (const stream of streams) {
      await expect.poll(() => stream.settings().length).toBe(2);
      await stream.close();
      expect(stream.consent()).toEqual(replies.sort(byRevision));
      expect(stream.settings()).toEqual(expect.arrayContaining(settings));
    }
  });

  it("605 a revoke before the job acquires locks discards its stale mark", async () => {
    const [v, f] = await Promise.all([user(), user()]);
    const id = await warmFriends(v, f);
    const before = await put(v, id, true);
    const stream = await watch(v);
    const fence = await observePushJob();
    const gate = await gateFriend();
    try {
      await put(f, id, true);
      await gate.entered;
      await put(f, id, false);
    } finally { gate.release(); }
    await fence(v);
    await stream.close();
    expect(stream.consent()).toEqual([]);
    expect(await read(v, id)).toEqual(before);
  });

  it("602 a socket already closing before the job starts is not connected", async () => {
    const [v, f] = await Promise.all([user(), user()]);
    const id = await warmFriends(v, f);
    const before = await put(v, id, true);
    const stream = await watch(v);
    const socket = Object.assign([...app.websocketServer.clients].at(-1)!, {} as { pause(): void; resume(): void });
    const fence = await observePushJob();
    socket.pause();
    socket.close();
    try {
      expect(socket.readyState).toBe(socket.CLOSING);
      await put(f, id, true);
      await fence(v);
      expect(socket.readyState).toBe(socket.CLOSING);
    } finally { socket.resume(); socket.terminate(); await stream.close(); }
    await put(f, id, false);
    expect(stream.consent()).toEqual([]);
    expect(await read(v, id)).toEqual(before);
  });

  it("606 delivered mutual must be marked before a different value can reuse its revision", async () => {
    const [v, f] = await Promise.all([user(), user()]);
    const id = await warmFriends(v, f);
    await put(v, id, true);
    const stream = await watch(v);
    await put(f, id, true);
    await expect.poll(() => stream.consent().length).toBe(1);
    const mutual = stream.consent()[0]!;
    expect(mutual).toMatchObject({ mutual: true, revision: 4 });
    await put(f, id, false);
    const next = await read(v, id);
    await stream.close();
    expect(next).toEqual({ ...mutual, mutual: false, revision: 5 });
  });

  it("607 an HTTP read disconnected before the friend even enables is not a served value", async () => {
    const { vi } = await import("vitest");
    const friendsModule = await import("./friends.js");
    const [v, f] = await Promise.all([user(), user()]);
    const id = await warmFriends(v, f);
    const before = await put(v, id, true);
    const entered = latch(), release = latch(), closed = latch();
    const original = friendsModule.activeFriendship;
    const spy = vi.spyOn(friendsModule, "activeFriendship").mockImplementationOnce(async (...args) => {
      entered.resolve();
      await release.promise;
      return original(...args);
    });
    app.server.once("request", (_, res) => res.once("close", closed.resolve));
    const controller = new AbortController();
    const request = fetch(origin.replace(/^ws/, "http") + consentPath(id), {
      headers: { authorization: "Bearer " + v.sessionToken }, signal: controller.signal,
    }).then(() => false, () => true);
    try {
      await entered.promise;
      controller.abort();
      expect(await request).toBe(true);
      await closed.promise;
      await put(f, id, true);
    } finally { release.resolve(); spy.mockRestore(); }
    // Drain all active DB work before the revoke.
    await sleep(100);
    await expect.poll(() => db.pool.totalCount - db.pool.idleCount).toBeLessThanOrEqual(1);
    await put(f, id, false);
    expect(await read(v, id)).toEqual(before);
  });

  it("602 a half-open connection with no outbound progress must not be marked", async () => {
    const [v, f] = await Promise.all([user(), user()]);
    const id = await warmFriends(v, f);
    const before = await put(v, id, true);
    const stream = await watch(v);
    const socket = [...app.websocketServer.clients].at(-1)!;
    // Model a black-holed transport before the enable. No frames or ping responses can get through.
    const transport = (socket as unknown as { _socket: import("node:net").Socket })._socket;
    const fence = await observePushJob();
    transport.cork();
    try {
      socket.ping();
      await sleep(300);
      expect(socket.bufferedAmount).toBeGreaterThan(0);
      await put(f, id, true);
      await fence(v);
      await put(f, id, false);
      expect(stream.consent()).toEqual([]);
      expect(await read(v, id)).toEqual(before);
    } finally { socket.terminate(); await stream.close(); }
  });

  it.each(["block", "remove"])("queued friend job vs %s drops the mark", async kind => {
    const [v, f] = await Promise.all([user(), user()]);
    const id = await warmFriends(v, f);
    const before = await put(v, id, true);
    const stream = await watch(v);
    const gate = await gateFriend();
    const fence = await observePushJob();
    try {
      await put(f, id, true);
      await gate.entered;
      if (kind === "block") {
        expect((await send("POST", "/v1/blocks", f, { accountId: v.accountId })).statusCode).toBe(204);
      } else {
        // The pinned backend has no unfriend route. Exercise the removed resource independently of blocks.
        await db.pool.query("UPDATE friendships SET removed_at = clock_timestamp() WHERE id = $1", [id]);
      }
    } finally { gate.release(); }
    await fence(v);
    await stream.close();
    expect(stream.consent()).toEqual([]);
    expect((await send("GET", consentPath(id), v)).statusCode).toBe(404);
    const stored = await db.pool.query(`SELECT CASE WHEN account_a = $2 THEN consent_served_revision_a
      ELSE consent_served_revision_b END AS r FROM friendships WHERE id = $1`, [id, v.accountId]);
    expect(stored.rows[0].r).toBe(before.revision);
  });

  it("concurrent warm-up GET and enable agree with both streams", async () => {
    const [v, f] = await Promise.all([user(), user()]);
    const id = await friends(v, f);
    await chat(v, id);
    await chat(f, id);
    const [a, b] = await Promise.all([watch(v), watch(f)]);
    await db.pool.query("UPDATE friendships SET since = clock_timestamp() - interval '25 hours' WHERE id = $1", [id]);
    const [mine, other] = await Promise.all([put(v, id, true), read(f, id)]);
    expect(mine).toMatchObject({ mine: true, warmedUp: true, mutual: false, revision: 3 });
    expect(other).toMatchObject({ mine: false, warmedUp: true, mutual: false, revision: 2 });
    await expect.poll(() => a.consent()).toEqual([other, mine]);
    await expect.poll(() => b.consent()).toEqual([other]);
    await Promise.all([a.close(), b.close()]);
  });

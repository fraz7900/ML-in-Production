
  // ===== Round-2 Opus probes (T-016, 0be9a1b). Appended inside the integration describe of backend.test.ts. =====
  const probeLog = (record: object) => { process.stdout.write(`PROBE ${JSON.stringify(record)}\n`); };

  it("PROBE-A late single forward while fenced: old JWT admission window until the next cleanup pass", async () => {
    const { a, b, call, jwt, expiresAt } = await acceptedCallWithToken(2);
    const proxy = await intermediary("unavailable");
    const maintenance = buildApp({ ...db, media, maintenance: true, log: (line) => logLines.push(line) });
    try {
      expect((await token(a, call.id)).statusCode).toBe(503);
      expect((await block(a, b)).statusCode).toBe(503);
      await waitPast(new Date(Date.parse(expiresAt) + 5_300));
      // A record that has been uncertain for a while: the backoff is at its 30 s cap.
      await db.pool.query("UPDATE room_cleanup SET attempts = 29 WHERE call_id = $1", [call.id]);
      await retryCleanupNow(call.id);
      const { rows } = await db.pool.query<{ wait_ms: number }>(
        "SELECT (extract(epoch from retry_at - clock_timestamp()) * 1000)::int AS wait_ms FROM room_cleanup WHERE call_id = $1",
        [call.id]);
      await maintenance.ready();
      await forwardHeld(proxy);
      const forwardedAt = Date.now();
      const joined = await join(jwt);
      const admittedAfterMs = Date.now() - forwardedAt;
      const msPastSignedExpiry = Date.now() - Date.parse(expiresAt);
      await expect.poll(async () => (await liveKit.listRooms([call.id])).length, { timeout: 45_000, interval: 250 }).toBe(0);
      const removedAfterMs = Date.now() - forwardedAt;
      joined?.destroy();
      probeLog({ probe: "A", nextPassInMs: rows[0]?.wait_ms, blockedUserAdmitted: joined !== null, admittedAfterMs,
        msPastSignedExpiry, roomRemovedAfterMs: removedAfterMs,
        rowsAfter: [await cleanupRows(call.id), await provisioningStates(call.id)] });
    } finally {
      await maintenance.close();
      proxy.restore();
      await media.close(call.id, []);
    }
  }, 90_000);

  it.each([301, 302, 303, 307, 308])("PROBE-B redirect %i to the real LiveKit CreateRoom is never followed", async (status) => {
    const callId = `call_probe_redirect_${status}_${Date.now()}`;
    const upstream = db.config.LIVEKIT_URL.replace(/^ws/, "http");
    const server = createHttpServer((incoming, outgoing) => {
      incoming.resume();
      outgoing.writeHead(status, { location: new URL(incoming.url ?? "/", upstream).href }).end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const redirected = liveKitMedia({ ...db.config, LIVEKIT_URL: `ws://127.0.0.1:${(server.address() as { port: number }).port}` });
      const failure: unknown = await redirected.open(callId, "nonce").then(() => "resolved", (error: unknown) => error);
      const rooms = await liveKit.listRooms([callId]);
      probeLog({ probe: "B", status, outcome: failure === "resolved" ? "resolved" : (failure as Error).constructor.name,
        notSent: failure instanceof RoomCreateNotSent, roomCreatedOnLiveKit: rooms.length > 0 });
      expect(failure).not.toBe("resolved");
      expect(failure).not.toBeInstanceOf(RoomCreateNotSent);
      expect(rooms).toHaveLength(0);
    } finally {
      server.closeAllConnections();
      server.close();
      await liveKit.deleteRoom(callId).catch(() => undefined);
    }
  });

  it("PROBE-C four locked recipients with five sockets each: unrelated chat HTTP and WS latency", async () => {
    const locked = await Promise.all(Array.from({ length: 4 }, () => Promise.all([deliveryUser(), deliveryUser()])));
    const [c, d] = await Promise.all([deliveryUser(), deliveryUser()]);
    const pairs = await Promise.all(locked.map(([x, y]) => friends(x, y)));
    const unrelatedPair = await friends(c, d);
    const lockedSockets = (await Promise.all(locked.map(([, y]) => Promise.all(Array.from({ length: 5 }, () => watch(y)))))).flat();
    const right = await watch(d);
    const { Client } = await import("pg");
    const locker = new Client({ connectionString: db.config.DATABASE_URL });
    await locker.connect();
    try {
      await locker.query("BEGIN");
      await locker.query("SELECT 1 FROM sessions WHERE account_id = ANY($1) FOR UPDATE", [locked.map(([, y]) => y.accountId)]);
      const statuses = await Promise.all(locked.map(([x], index) => chat(x, pairs[index]!, "to a locked session")));
      await new Promise((resolve) => setTimeout(resolve, 200));
      const started = Date.now();
      const response = await chat(c, unrelatedPair, "unrelated");
      const httpMs = Date.now() - started;
      let wsMs: number | null = null;
      if (response.statusCode === 201) {
        const id = ChatMessage.parse(response.json()).id;
        await expect.poll(() => right.events.some((event) => event.type === "chat.message" && event.message.id === id),
          { timeout: 45_000, interval: 50 }).toBe(true);
        wsMs = Date.now() - started;
      }
      probeLog({ probe: "C", lockedChatStatuses: statuses.map((s) => s.statusCode), unrelatedStatus: response.statusCode,
        unrelatedHttpMs: httpMs, unrelatedWsEventMs: wsMs });
    } finally {
      await locker.query("ROLLBACK").catch(() => undefined);
      await locker.end();
      for (const { socket } of lockedSockets) socket.close();
      right.socket.close();
    }
  }, 90_000);

  it("PROBE-E accepted call with an ambiguous CreateRoom: the pair can ring again and get a working call", async () => {
    const [a, b] = await Promise.all([deliveryUser(), deliveryUser()]);
    const friendship = await callEnabled(a, b);
    const first = await registeredCall(a, friendship);
    const proxy = await intermediary("unavailable");
    let acceptStatus: number;
    let stuckToken: number;
    let states: unknown;
    try {
      acceptStatus = (await action(b, first.id, "accept")).statusCode;
      states = await provisioningStates(first.id);
      stuckToken = (await token(b, first.id)).statusCode;
    } finally {
      proxy.restore();
    }
    const stuckTokenAfterRestore = (await token(b, first.id)).statusCode;
    const again = await ring(a, friendship);
    let second: Call | undefined;
    let secondAccept: number | undefined;
    let secondToken: number | undefined;
    if (again.statusCode === 201) {
      second = Call.parse(again.json());
      secondAccept = (await action(b, second.id, "accept")).statusCode;
      secondToken = (await token(b, second.id)).statusCode;
    }
    const firstRows = [await cleanupRows(first.id), await provisioningStates(first.id)];
    probeLog({ probe: "E", acceptStatus: acceptStatus!, statesAfterAccept: states, stuckToken: stuckToken!,
      stuckTokenAfterRestore, ringAgain: again.statusCode, ringAgainBody: again.statusCode === 201 ? undefined : again.json(),
      secondAccept, secondToken, firstCallRowsAfter: firstRows });
    if (second) await action(a, second.id, "end");
  }, 30_000);

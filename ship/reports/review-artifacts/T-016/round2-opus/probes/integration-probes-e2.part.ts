
  it("PROBE-E2 ambiguous accepted call: ring-again sequence until the pair gets a working call", async () => {
    const [a, b] = await Promise.all([deliveryUser(), deliveryUser()]);
    const friendship = await callEnabled(a, b);
    const first = await registeredCall(a, friendship);
    const proxy = await intermediary("unavailable");
    let acceptStatus: number;
    try {
      acceptStatus = (await action(b, first.id, "accept")).statusCode;
    } finally {
      proxy.restore();
    }
    const rings: Array<{ status: number; body?: unknown }> = [];
    let second: Call | undefined;
    for (let i = 0; i < 3 && !second; i++) {
      const again = await ring(a, friendship);
      rings.push({ status: again.statusCode, body: again.statusCode === 201 ? undefined : again.json() });
      if (again.statusCode === 201) second = Call.parse(again.json());
    }
    const firstState = (await db.pool.query<{ state: string }>("SELECT state FROM calls WHERE id = $1", [first.id])).rows[0]?.state;
    let secondAccept: number | undefined;
    let secondToken: number | undefined;
    if (second) {
      secondAccept = (await action(b, second.id, "accept")).statusCode;
      secondToken = (await token(b, second.id)).statusCode;
    }
    const firstEnd = (await action(a, first.id, "end")).statusCode;
    probeLog({ probe: "E2", acceptStatus: acceptStatus!, rings, firstCallState: firstState, secondAccept, secondToken,
      firstCallEndAfter: firstEnd, firstCallRowsAfter: [await cleanupRows(first.id), await db.pool.query(
        "SELECT count(*)::int AS n FROM room_provisioning WHERE call_id = $1", [first.id]).then((r) => r.rows[0].n)] });
    if (second) await action(a, second.id, "end");
  }, 30_000);

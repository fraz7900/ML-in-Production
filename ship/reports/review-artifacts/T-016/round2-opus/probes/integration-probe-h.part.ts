
  it("PROBE-H operator release of an accepted call's ambiguous record lets maintenance re-provision it", async () => {
    const [a, b] = await Promise.all([deliveryUser(), deliveryUser()]);
    const call = await registeredCall(a, await callEnabled(a, b));
    const proxy = await intermediary("unavailable");
    let acceptStatus: number;
    try {
      acceptStatus = (await action(b, call.id, "accept")).statusCode;
    } finally {
      proxy.restore();
    }
    const before = { states: await provisioningStates(call.id), token: (await token(b, call.id)).statusCode };
    const nonce = (await db.pool.query<{ nonce: string }>("SELECT nonce FROM room_provisioning WHERE call_id = $1", [call.id])).rows[0]!.nonce;
    await db.pool.query(OPERATOR_RELEASE, [call.id, nonce]);
    const maintenance = buildApp({ ...db, media, maintenance: true, log: (line) => logLines.push(line) });
    await maintenance.ready();
    let after: number | undefined;
    try {
      await expect.poll(async () => (after = (await token(b, call.id)).statusCode), { timeout: 6_000, interval: 250 }).toBe(200);
    } finally {
      await maintenance.close();
      process.stdout.write(`PROBE ${JSON.stringify({ probe: "H", acceptStatus: acceptStatus!, before, tokenAfterRelease: after,
        statesAfter: await provisioningStates(call.id) })}\n`);
      await action(a, call.id, "end");
    }
  }, 20_000);

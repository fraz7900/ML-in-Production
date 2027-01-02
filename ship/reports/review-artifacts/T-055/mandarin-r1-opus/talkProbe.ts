  // Reviewer O: zh through a practice request, as the asker and the person asked see it.
  it("probe zh: a practice request is stored and read back with its language", async () => {
    const [a, b, c] = await people(3);
    await run("UPDATE accounts SET languages = '{zh}' WHERE id = ANY($1)", [a!.accountId, b!.accountId]);
    const body = (to: User) => ({ ...choice(to), language: "zh" });
    const made = await s.send(s.role("ask"), "POST", "/v1/talk-requests", a!, body(b!));
    expect(made.statusCode).toBe(201);
    const request = TalkRequest.parse(made.json());
    expect(request.language).toBe("zh");
    for (const who of [a!, b!]) {
      const read = await s.send(s.role("read"), "GET", "/v1/talk-requests", who);
      expect(read.json()).toMatchObject({ items: [{ id: request.id, language: "zh" }] });
    }
    // The person asked has no Chinese: refused as for every other language.
    await run("UPDATE talk_requests SET status = 'cancelled', closed_at = now() WHERE id = $1", request.id);
    expect((await s.send(s.role("ask"), "POST", "/v1/talk-requests", a!, body(c!))).statusCode).toBe(409);
  });
});

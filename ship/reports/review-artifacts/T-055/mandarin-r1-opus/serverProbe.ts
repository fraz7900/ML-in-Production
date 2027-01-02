  // Reviewer O: zh through the friend request, the friendship, the search and its cursor.
  it("probe zh: friend request, both lists, acceptance, search pages and their cursor", async () => {
    const [viewer, other] = [await user(), await user()];
    const speakers = [await user(), await user(), await user()];
    for (const one of speakers) expect((await profile(one, ["chess"], ["zh"])).json()).toMatchObject({ languages: ["zh"] });
    expect((await profile(other, ["chess"], ["ur"])).statusCode).toBe(200);
    expect((await profile(viewer, ["chess"], ["ur", "zh"])).json()).toMatchObject({ languages: ["ur", "zh"] });
    expect((await send("GET", `/v1/profiles/${speakers[0]!.accountId}`, viewer)).json()).toMatchObject({ languages: ["zh"] });

    const seen: string[] = [];
    let next: string | null = null;
    let pages = 0;
    do {
      const answer = await send("GET", `/v1/discovery?languages=zh&limit=1${next === null ? "" : `&cursor=${next}`}`, viewer);
      expect(answer.statusCode).toBe(200);
      const page = DiscoveryPage.parse(answer.json());
      expect(page.items.every((row) => row.languages.includes("zh"))).toBe(true);
      seen.push(...page.items.map((row) => row.accountId));
      next = page.nextCursor;
    } while (next !== null && ++pages < 60);
    expect(new Set(seen).size).toBe(seen.length);
    for (const one of speakers) expect(seen).toContain(one.accountId);
    expect(seen).not.toContain(other.accountId);
    const first = DiscoveryPage.parse((await send("GET", "/v1/discovery?languages=zh&limit=1", viewer)).json());
    expect((await send("GET", `/v1/discovery?languages=en&limit=1&cursor=${first.nextCursor}`, viewer)).statusCode).toBe(400);

    const body = { introPromptId: "practise_language", introLanguage: "zh" };
    expect((await send("POST", "/v1/friend-requests", other, { to: viewer.accountId, ...body })).statusCode).toBe(400);
    const made = await send("POST", "/v1/friend-requests", viewer, { to: speakers[0]!.accountId, ...body });
    expect(made.statusCode).toBe(201);
    const request = FriendRequest.parse(made.json());
    expect(request.introLanguage).toBe("zh");
    for (const one of [viewer, speakers[0]!]) {
      expect((await send("GET", "/v1/friend-requests", one)).json<{ items: FriendRequest[] }>().items)
        .toContainEqual(expect.objectContaining({ id: request.id, introLanguage: "zh" }));
    }
    expect((await requestAction(request, speakers[0]!, "accept")).json()).toMatchObject({ status: "accepted", introLanguage: "zh" });
  });

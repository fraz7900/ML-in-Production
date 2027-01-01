
  // Reviewer O, round 5: the same harness, with the request that made the removed friendship (older than its `since`).
  async function lateSuccessOld(friends: () => Promise<{ items: unknown[] }>) {
    let release!: () => void;
    const a = await profile([OLD_ONE], friends, (api) => {
      api.unfriend = () => new Promise<void>((done) => (release = done));
      removeFriend(api, api, FOX as never);
    });
    a.shown.unmount();
    release();
    await a.shown.pass(50);
    return a.api;
  }

  it.each([
    ["cannot be read", down],
    ["is still loading", hanging],
    ["is whole and without them", none],
  ])("5O-a 434 with the real old request ends at the first good read of the requests alone, while the friends list %s", async (_, friends) => {
    const api = await lateSuccessOld(() => Promise.resolve({ items: [FOX] }));
    api.listFriendRequests = down;
    const b = await profile([], friends, undefined, api);
    expect(b.offered()).toBe(false);
    expect(b.text()).toContain(CONNECTED);
    await b.block();
    expect(b.text()).toContain(BLOCK_CHAT_TEXT);
    api.listFriendRequests = () => Promise.resolve({ items: [OLD_ONE] as never });
    await b.again();
    expect(b.offered()).toBe(true);
    expect(b.text()).not.toContain(CONNECTED);
    b.shown.unmount();
  });

  it("5O-b the test's own data: a request newer than the friendship needs both lists", async () => {
    const api = await lateSuccess(() => Promise.resolve({ items: [FOX] }));
    api.listFriendRequests = () => Promise.resolve({ items: [OLD] as never });
    const b = await profile([], down, undefined, api);
    expect(b.offered()).toBe(false);
    b.shown.unmount();
  });

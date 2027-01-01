// Reviewer O, round 5 (D-648): the whole signed-in app. The names say what should hold.
type App = Awaited<ReturnType<typeof app>>;
const AGAIN = { ...NEW, status: "accepted" };
const blockWarns = async (a: App) => {
  await a.press("Block");
  return a.text().includes(BLOCK_CHAT_TEXT);
};
/** 434: the removal runs, the profile is visited and left, then the 204 arrives. */
const visitedThenRemoved = async (a: App) => {
  const finish = await backWhileRemoving(a, ok);
  await a.profile();
  expect(isKnownFriend(a.scope!, FRIEND)).toBe(true);
  await a.press("Back");
  a.good(LIST, { items: [OWL] });
  finish();
  await a.pass(200);
  expect(removalsOf(a.scope!).get(FRIENDSHIP)?.done).toBe(true);
};

describe("434, how large", () => {
  it("both lists can be read: offered as soon as they are, and no loss of a chat is said", async () => {
    const a = await app({ [REQUESTS]: { items: [OLD] } }, true);
    await visitedThenRemoved(a);
    await a.press("calm_fox");
    await a.pass(700);
    expect(a.offered()).toBe(true);
    expect(a.text()).not.toContain(CONNECTED);
    expect(await blockWarns(a)).toBe(false);
    a.end();
  });

  it("requests slow: connected and a warning first, offered when they answer", async () => {
    const a = await app({ [REQUESTS]: { items: [OLD] } }, true);
    await visitedThenRemoved(a);
    const slow = a.held(REQUESTS, () => jsonResponse({ items: [OLD] }));
    await a.press("calm_fox");
    await a.pass(700);
    expect({ offered: a.offered(), connected: a.text().includes(CONNECTED) }).toEqual({ offered: false, connected: true });
    slow();
    await a.pass(200);
    expect(a.offered()).toBe(true);
    a.end();
  });

  it("requests fail three times: stays, warns; the first good one ends it, for later visits and rebuilt screens too", async () => {
    const a = await app({ [REQUESTS]: { items: [OLD] } }, true);
    await visitedThenRemoved(a);
    a.no(REQUESTS, 503);
    await a.press("calm_fox");
    await a.pass(700);
    for (let one = 0; one < 3; one += 1) {
      await a.reconnect();
      expect({ offered: a.offered(), connected: a.text().includes(CONNECTED) }).toEqual({ offered: false, connected: true });
    }
    a.good(REQUESTS, { items: [OLD] });
    a.no(LIST, 503);
    await a.reconnect();
    expect(a.offered()).toBe(true);
    await a.press("Back");
    a.no(REQUESTS, 503);
    await a.press("calm_fox");
    await a.pass(700);
    expect(a.offered()).toBe(true);
    await a.again();
    await a.profile();
    expect(a.offered()).toBe(true);
    a.end();
  });

  it("the profile is still open when the 204 comes, and every read fails: offered at once", async () => {
    const a = await app({ [REQUESTS]: { items: [OLD] } }, true);
    const finish = await backWhileRemoving(a, ok);
    await a.profile();
    expect(a.offered()).toBe(false);
    a.no(LIST, 503);
    a.no(REQUESTS, 503);
    finish();
    await a.pass(200);
    expect(a.offered()).toBe(true);
    a.end();
  });

  it("the profile was visited only before the removal: forgotten at the success, with every read failing", async () => {
    const a = await app({ [REQUESTS]: { items: [OLD] } }, true);
    await a.profile();
    expect(isKnownFriend(a.scope!, FRIEND)).toBe(true);
    await a.press("Back");
    await a.press("Friends");
    await a.press("calm_fox");
    const finish = a.held(REMOVE, ok);
    await a.remove();
    a.no(LIST, 503);
    a.no(REQUESTS, 503);
    finish();
    await a.pass(200);
    expect(isKnownFriend(a.scope!, FRIEND)).toBe(false);
    a.end();
  });
});

describe("482 with what came in since", () => {
  const friendAgainThenLate = async (a: App) => {
    const late = await backWhileRemoving(a, ok);
    a.good(LIST, { items: [OWL] });
    await a.pass(SAFETY_ANSWER_LIMIT_MS);
    expect(a.text()).toContain(REMOVED);
    a.good(REQUESTS, { items: [OLD, AGAIN] });
    a.good(LIST, { items: [OWL, FOX_AGAIN] });
    return late;
  };

  it("the late success on Friends says nothing beside the new friend, and the row stays", async () => {
    const a = await app({ [REQUESTS]: { items: [OLD] } }, true);
    const late = await friendAgainThenLate(a);
    await a.profile();
    expect(a.offered()).toBe(false);
    await a.press("Back");
    await a.press("Friends");
    await a.reconnect();
    late();
    await a.pass(200);
    expect(a.text()).not.toContain(REMOVED);
    expect(a.text()).not.toContain(UNKNOWN);
    expect(a.buttons("calm_fox")).toHaveLength(1);
    a.end();
  });

  it("the screens are built again between: the friend is kept through the late success", async () => {
    const a = await app({ [REQUESTS]: { items: [OLD] } }, true);
    const late = await friendAgainThenLate(a);
    await a.profile();
    await a.press("Back");
    await a.again();
    await a.profile();
    await a.press("Back");
    a.no(REQUESTS, 503);
    a.no(LIST, 503);
    late();
    await a.pass(200);
    await a.press("calm_fox");
    await a.pass(700);
    expect(a.offered()).toBe(false);
    expect(await blockWarns(a)).toBe(true);
    a.end();
  });

  it("the new friendship is removed too: forgotten at that success, though the first one left it alone", async () => {
    const a = await app({ [REQUESTS]: { items: [OLD] } }, true);
    const late = await friendAgainThenLate(a);
    await a.profile();
    await a.press("Back");
    late();
    await a.pass(200);
    expect(isKnownFriend(a.scope!, FRIEND)).toBe(true);
    await a.press("Friends");
    await a.reconnect();
    await a.press("calm_fox");
    a.no(REQUESTS, 503);
    await a.remove();
    await a.pass(200);
    expect(a.sent(`DELETE /v1/friendships/${THIRD}`)).toBe(1);
    expect(isKnownFriend(a.scope!, FRIEND)).toBe(false);
    a.end();
  });
});

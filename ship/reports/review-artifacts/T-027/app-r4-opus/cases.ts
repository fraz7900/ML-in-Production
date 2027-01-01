// Reviewer O, round 4 (D-645): cases of this round. The names say what should hold; a red one is a finding or a note.
type App = Awaited<ReturnType<typeof app>>;
const WITH = { items: [FOX, OWL] };
const WITHOUT = { items: [OWL] };
const list = (body: unknown) => () => jsonResponse(body);
const seen = (a: App) => ({ removed: a.text().includes(REMOVED), unknown: a.text().includes(UNKNOWN), row: a.rowOfFox() });
/** The removal is asked for, the chat is left, "Friends" is shown. */
const removeAndBack = async (a: App, answer: () => Response) => {
  await a.press("calm_fox");
  const settle = a.held(REMOVE, answer);
  await a.remove();
  await a.press("Back");
  return settle;
};

describe("W1 a read under way when the failure comes", () => {
  it("answers without the friend, and the new read fails: nothing is claimed", async () => {
    const a = await app();
    const settle = await removeAndBack(a, failed);
    const before = a.held(LIST, list(WITHOUT));
    await a.reconnect();
    a.no(LIST, 503);
    settle();
    await a.pass(200);
    expect(seen(a)).toEqual({ removed: false, unknown: true, row: true });
    before();
    await a.pass(200);
    expect(seen(a)).toEqual({ removed: false, unknown: true, row: false });
    a.good(LIST, WITHOUT);
    await a.reconnect();
    expect(seen(a)).toEqual({ removed: true, unknown: false, row: false });
    a.end();
  });

  it("answers without the friend after the new one that holds them: the new one stands", async () => {
    const a = await app();
    const settle = await removeAndBack(a, failed);
    const before = a.held(LIST, list(WITHOUT));
    await a.reconnect();
    a.good(LIST, WITH);
    settle();
    await a.pass(200);
    before();
    await a.pass(200);
    expect(seen(a)).toEqual({ removed: false, unknown: true, row: true });
    a.end();
  });

  it("answers with the friend after the new one without them: the plain words stand", async () => {
    const a = await app();
    const settle = await removeAndBack(a, failed);
    const before = a.held(LIST, list(WITH));
    await a.reconnect();
    a.good(LIST, WITHOUT);
    settle();
    await a.pass(200);
    expect(seen(a)).toEqual({ removed: true, unknown: false, row: false });
    before();
    await a.pass(200);
    expect(seen(a)).toEqual({ removed: true, unknown: false, row: false });
    a.end();
  });

  it("answers with the friend before the new one without them: first open, then the plain words", async () => {
    const a = await app();
    const settle = await removeAndBack(a, failed);
    const before = a.held(LIST, list(WITH));
    await a.reconnect();
    const after = a.held(LIST, list(WITHOUT));
    settle();
    await a.pass(200);
    before();
    await a.pass(200);
    expect(seen(a)).toEqual({ removed: false, unknown: true, row: true });
    after();
    await a.pass(200);
    expect(seen(a)).toEqual({ removed: true, unknown: false, row: false });
    a.end();
  });
});

describe("W2 words that come and go", () => {
  it("unclear, gone, back, gone: nothing false at any step, and it comes to rest", async () => {
    const a = await app();
    const settle = await removeAndBack(a, failed);
    a.good(LIST, WITHOUT);
    settle();
    await a.pass(200);
    const steps = [seen(a)];
    for (const body of [WITH, WITHOUT, WITH]) {
      a.good(LIST, body);
      await a.reconnect();
      steps.push(seen(a));
    }
    const reads = a.sent(LIST);
    await a.pass(60_000);
    expect(a.sent(LIST)).toBe(reads);
    a.end();
    expect(steps).toEqual([
      { removed: true, unknown: false, row: false },
      { removed: false, unknown: false, row: true },
      { removed: false, unknown: false, row: false },
      { removed: false, unknown: false, row: true },
    ]);
  });

  it("a refusal is not turned into the plain words by any list", async () => {
    const a = await app();
    const settle = await removeAndBack(a, refused);
    settle();
    await a.pass(200);
    const words = a.text();
    expect(words).not.toContain(UNKNOWN);
    a.good(LIST, WITHOUT);
    await a.reconnect();
    expect(a.text()).not.toContain(REMOVED);
    a.end();
  });

  it("an ordinary success keeps its words when an old read then answers with the friend", async () => {
    const a = await app();
    await a.press("calm_fox");
    const old = a.held(LIST, list(WITH));
    await a.reconnect();
    a.no(LIST, 503);
    await a.remove();
    await a.pass(200);
    expect(seen(a)).toEqual({ removed: true, unknown: false, row: false });
    old();
    await a.pass(200);
    expect(seen(a)).toEqual({ removed: true, unknown: false, row: false });
    a.end();
  });

  it("the chat closed by a 404 after an unclear removal keeps its words when a read asked before answers with the friend", async () => {
    const a = await app();
    a.answers.set(REMOVE, failed);
    await a.press("calm_fox");
    await a.remove();
    await a.pass(200);
    expect(a.inChat()).toBe(true);
    a.no(LIST, 503); // the read after the chat closed fails
    const old = a.held(LIST, list(WITH));
    a.no(HISTORY, 404);
    await a.reconnect();
    expect(seen(a)).toEqual({ removed: true, unknown: false, row: false });
    old();
    await a.pass(200);
    a.good(LIST, WITHOUT);
    await a.reconnect();
    expect(seen(a)).toEqual({ removed: true, unknown: false, row: false });
    a.end();
  });

  it("491: a second removal after the friend was back: what is said", async () => {
    const a = await app();
    const settle = await removeAndBack(a, failed);
    a.good(LIST, WITHOUT);
    settle();
    await a.pass(200);
    a.good(LIST, WITH);
    await a.reconnect();
    a.answers.set(REMOVE, ok);
    await a.press("calm_fox");
    await a.remove();
    await a.pass(200);
    expect(a.rowOfFox()).toBe(false);
    expect(a.text()).toContain(REMOVED);
    a.end();
  });
});

describe("W3 screens built again", () => {
  it.each([["running", 1], ["running", 2], ["unclear", 1], ["unclear", 2]])("the removal is %s, built again %i times, lists fail first: the first good list takes it back", async (when, times) => {
    const a = await app({}, true);
    for (let one = 0; one < 6; one += 1) await a.reconnect();
    const settle = await a.overThenBack(failed);
    if (when === "unclear") {
      settle();
      await a.pass(200);
    }
    for (let one = 0; one < Number(times); one += 1) await a.again();
    a.good(LIST, WITH);
    a.good(HISTORY, HELLO);
    await a.reconnect();
    await a.press("calm_fox");
    await a.pass(200);
    expect(a.inChat()).toBe(true);
    expect(a.text()).toContain("hello abc");
    a.end();
  });

  it("the removal runs on and succeeds in the new screens: said once, friend gone", async () => {
    const a = await app({}, true);
    const settle = await removeAndBack(a, ok);
    await a.again();
    a.good(LIST, WITHOUT);
    settle();
    await a.pass(200);
    expect(seen(a)).toEqual({ removed: true, unknown: false, row: false });
    a.end();
  });

  it("the removal fails in the new screens before their first list: only a list asked for after it counts", async () => {
    const a = await app({}, true);
    for (let one = 0; one < 6; one += 1) await a.reconnect();
    const settle = await removeAndBack(a, failed);
    const first = a.held(LIST, list(WITHOUT));
    await a.again();
    a.no(LIST, 503);
    settle();
    await a.pass(200);
    first();
    await a.pass(200);
    expect(seen(a)).toEqual({ removed: false, unknown: true, row: false });
    a.good(LIST, WITHOUT);
    await a.reconnect();
    expect(seen(a)).toEqual({ removed: true, unknown: false, row: false });
    a.end();
  });
});

describe("W4 a take-back whose read fails, then works", () => {
  it("says so, and the words go with the messages back", async () => {
    const a = await app();
    await a.overThenBack(ok);
    a.good(HISTORY, HELLO);
    await a.press("calm_fox");
    a.no(HISTORY, 503);
    a.good(LIST, WITH);
    await a.reconnect();
    expect(a.inChat()).toBe(true);
    const wrong = a.text();
    expect(wrong).not.toContain("hello abc");
    expect(wrong).toMatch(/went wrong|try again/i);
    a.good(HISTORY, HELLO);
    await a.reconnect();
    expect(a.text()).toContain("hello abc");
    expect(a.text()).not.toMatch(/went wrong/i);
    a.end();
  });
});

describe("W5 a friend again by the time the success comes", () => {
  const AGAIN = { ...NEW, status: "accepted" };
  it.each([["open", true, true], ["open", true, false], ["visited again", false, true], ["visited again", false, false]])("profile %s (open=%s, reads good=%s): no offer to a friend", async (_, stays, good) => {
    const a = await app({ [REQUESTS]: { items: [OLD] } });
    const settle = await removeAndBack(a, ok);
    await a.pass(SAFETY_ANSWER_LIMIT_MS); // unclear; the 204 is still on its way
    a.good(LIST, { items: [FOX_AGAIN, OWL] });
    a.good(REQUESTS, { items: [AGAIN, OLD] });
    await a.reconnect();
    await a.profile();
    expect(a.offered()).toBe(false);
    if (!stays) await a.press("Back");
    if (!good) {
      a.no(LIST, 503);
      a.no(REQUESTS, 503);
    }
    settle();
    await a.pass(200);
    if (!stays) {
      await a.press("calm_fox");
      await a.pass(700);
    }
    const offered = a.offered();
    a.end();
    expect(offered).toBe(false);
  });
});

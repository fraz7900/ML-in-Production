const OWL_HISTORY = `GET /v1/friendships/${SECOND}/messages`;
const NEW_FOX = { ...FOX, id: "fshp_HHHHHHHHHHHHHHHHHHHHHH" };
const ABC = { items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] };
const card = { accountId: FRIEND, handle: "calm_fox", interests: ["music"], languages: ["en"] };
type App = Awaited<ReturnType<typeof app>>;
const foxes = (a: App) => a.buttons("calm_fox").length;
const owls = (a: App) => a.buttons("quiet_owl").length;
const reconnect = async (a: App) => {
  mockSockets.at(-1)!.onStatus("open");
  await a.shown.pass(200);
};
/** The open chat closes as gone by its history; an older read of the friends stays out and the next ones fail. */
const closeWithOlder = async (a: App, items: unknown[], history = HISTORY) => {
  a.no(LIST, 503);
  const older = a.held(LIST, () => jsonResponse({ items }));
  a.no(history, 404);
  await reconnect(a);
  return async () => {
    older();
    await a.shown.pass(200);
  };
};

describe("the row of a closed chat", () => {
  it("D1 the friend removed me (no removal of mine): an older list does not bring the row back, a newer one does", async () => {
    const a = await app();
    await a.open();
    const older = await closeWithOlder(a, [FOX, OWL]);
    expect(a.text()).toContain(CHAT_GONE_TEXT);
    expect(foxes(a)).toBe(0);
    await older();
    expect(foxes(a)).toBe(0);
    expect(owls(a)).toBe(1);
    await a.tab("Settings");
    await a.tab("Friends");
    expect(foxes(a)).toBe(0);
    a.good(LIST, { items: [FOX, OWL] });
    await a.catchUp();
    expect(foxes(a)).toBe(1);
    a.shown.unmount();
  });

  it("D2 two chats close while older lists are out: neither row comes back, and a newer list brings both", async () => {
    const a = await app();
    await a.open();
    const first = await closeWithOlder(a, [FOX, OWL]);
    expect(foxes(a)).toBe(0);
    await a.open("quiet_owl");
    const second = await closeWithOlder(a, [FOX, OWL], OWL_HISTORY);
    expect(owls(a)).toBe(0);
    await first();
    expect([foxes(a), owls(a)]).toEqual([0, 0]);
    // The second older list was asked for after FOX's chat closed: it may bring FOX, never OWL.
    await second();
    expect([foxes(a), owls(a)]).toEqual([1, 0]);
    a.good(LIST, { items: [FOX, OWL] });
    await a.catchUp();
    expect([foxes(a), owls(a)]).toEqual([1, 1]);
    a.shown.unmount();
  });

  it("D2b two chats close, one older list from before both: neither row comes back", async () => {
    const a = await app();
    const older = a.held(LIST, () => jsonResponse({ items: [FOX, OWL] }));
    await a.catchUp();
    a.no(LIST, 503);
    a.no(HISTORY, 404);
    a.no(OWL_HISTORY, 404);
    await a.open();
    await a.shown.pass(200);
    expect(foxes(a)).toBe(0);
    await a.open("quiet_owl");
    await a.shown.pass(200);
    expect(owls(a)).toBe(0);
    older();
    await a.shown.pass(200);
    expect([foxes(a), owls(a)]).toEqual([0, 0]);
    a.good(LIST, { items: [FOX, OWL] });
    await a.catchUp();
    expect([foxes(a), owls(a)]).toEqual([1, 1]);
    a.shown.unmount();
  });

  it("D3 the same chat closes, comes back, closes again: hidden for an older list each time, never for good", async () => {
    const a = await app();
    for (let round = 0; round < 3; round += 1) {
      a.good(HISTORY, ABC);
      await a.open();
      expect(a.text()).toContain("hello abc");
      const older = await closeWithOlder(a, [FOX, OWL]);
      expect(foxes(a)).toBe(0);
      await older();
      expect(foxes(a)).toBe(0);
      a.good(LIST, { items: [FOX, OWL] });
      await reconnect(a);
      expect(foxes(a)).toBe(1);
    }
    a.shown.unmount();
  });

  it("D4 many failed reads in between: the first good one brings the friend back, and the chat can be used", async () => {
    const a = await app();
    await a.open();
    const older = await closeWithOlder(a, [FOX, OWL]);
    await older();
    for (let reads = 0; reads < 4; reads += 1) await a.catchUp();
    expect(foxes(a)).toBe(0);
    a.good(LIST, { items: [FOX, OWL] });
    a.good(HISTORY, ABC);
    await reconnect(a);
    expect(foxes(a)).toBe(1);
    await a.open();
    await a.shown.pass(200);
    expect(a.text()).toContain("hello abc");
    a.shown.unmount();
  });

  it("D5 the screens built again number their reads from 1: the friend shows with the first list", async () => {
    const a = await app(true);
    for (let reads = 0; reads < 6; reads += 1) await a.catchUp();
    await a.open();
    const older = await closeWithOlder(a, [FOX, OWL]);
    expect(foxes(a)).toBe(0);
    a.good(LIST, { items: [FOX, OWL] });
    await a.again();
    expect(foxes(a)).toBe(1);
    await older();
    expect(foxes(a)).toBe(1);
    a.shown.unmount();
  });

  it("D6 a full list asked for after the closing: with the friend the row is back, without it stays out", async () => {
    const many = Array.from({ length: MAX_LIST_ITEMS - 1 }, (_, at) => ({ ...OWL, id: `fshp_${String(at).padStart(22, "0")}`, friendHandle: `owl_${at}` }));
    const a = await app();
    await a.open();
    const older = await closeWithOlder(a, [FOX, ...many]);
    await older();
    expect(foxes(a)).toBe(0);
    a.good(LIST, { items: [OWL, ...many] });
    await a.catchUp();
    expect(foxes(a)).toBe(0);
    a.good(LIST, { items: [FOX, ...many] });
    await a.catchUp();
    expect(foxes(a)).toBe(1);
    a.shown.unmount();
  });

  it.each([true, false])("D7 after the closing that person's new request is accepted: the chat opens and the row stands (friendship in the answer: %s)", async (given) => {
    const asked = makeRequest({ introPromptId: "ask_song" });
    const a = await app(false, (s) => s.good("GET /v1/friend-requests", { items: [asked] }));
    a.good(`POST /v1/friend-requests/${asked.id}/actions`, { ...asked, status: "accepted", ...(given ? { friendship: NEW_FOX } : {}) });
    a.good(`GET /v1/friendships/${NEW_FOX.id}/messages`, ABC);
    await a.open();
    const older = await closeWithOlder(a, [FOX, OWL]);
    await older();
    await a.tab("Requests");
    a.good(LIST, { items: [NEW_FOX, OWL] });
    await a.press("Accept");
    await a.shown.pass(200);
    expect(a.text()).toContain("hello abc");
    await a.press("Back");
    await a.shown.pass(200);
    await a.tab("Friends");
    expect(foxes(a)).toBe(1);
    a.shown.unmount();
  });

  it("D8 an older server and only the older list: an accepted question does not land in the closed chat", async () => {
    const asked = makeRequest({ introPromptId: "ask_song" });
    const a = await app(false, (s) => s.good("GET /v1/friend-requests", { items: [asked] }));
    a.good(`POST /v1/friend-requests/${asked.id}/actions`, { ...asked, status: "accepted" });
    await a.open();
    const older = await closeWithOlder(a, [FOX, OWL]);
    await a.tab("Requests");
    await a.press("Accept");
    await older();
    expect(a.sent(`GET /v1/friendships/${FRIENDSHIP}/messages`).length).toBe(2);
    expect(a.text()).not.toContain("hello abc");
    a.shown.unmount();
  });

  it.each([true, false])("D9 Find friends after the closing: what the profile offers (the friendship still stands: %s)", async (stands) => {
    const a = await app();
    a.good("GET /v1/discovery", { items: [card], nextCursor: null });
    a.good(`GET /v1/profiles/${FRIEND}`, card);
    a.good("GET /v1/friend-requests", { items: [makeRequest({ status: "accepted", createdAt: "2026-11-30T10:00:00.000Z" })] });
    const offered = () => a.shown.drawn().some(({ props }) => props["label"] === DISCOVERY_LABELS.sendRequest);
    await a.open();
    const older = await closeWithOlder(a, [FOX, OWL]);
    await older();
    await a.tab("Find friends");
    await a.press("Music");
    await a.press("Browse");
    await a.press("calm_fox");
    await a.shown.pass(200);
    expect(offered()).toBe(false); // nobody has said yet, after the closing, that the friendship is over
    a.good(LIST, { items: stands ? [FOX, OWL] : [OWL] });
    await a.catchUp();
    expect(offered()).toBe(!stands);
    a.shown.unmount();
  });

  it("D10 a report left open when the chat went: the row stays out after the form is left", async () => {
    const a = await app();
    await a.open();
    await a.press("Report message");
    const older = await closeWithOlder(a, [FOX, OWL]);
    console.log("SEEN D10 open:", JSON.stringify(a.text().slice(0, 300)));
    await older();
    await a.press("Back");
    await a.shown.pass(200);
    console.log("SEEN D10 after:", foxes(a), a.text().includes(CHAT_GONE_TEXT));
    expect(foxes(a)).toBe(0);
    a.good(LIST, { items: [FOX, OWL] });
    await a.catchUp();
    expect(foxes(a)).toBe(1);
    a.shown.unmount();
  });

  it.each([false, true])("D11 my removal is answered while the chat is over: words and row agree (success: %s)", async (success) => {
    const a = await app();
    await a.open();
    const answer = a.held(REMOVE, success ? ok : failed);
    await a.remove();
    const older = await closeWithOlder(a, [FOX, OWL]);
    answer();
    await a.shown.pass(200);
    expect(a.text()).toContain(REMOVED);
    expect(foxes(a)).toBe(0);
    await older();
    expect(a.text()).toContain(REMOVED);
    expect(foxes(a)).toBe(0);
    a.good(LIST, { items: [FOX, OWL] });
    await a.catchUp();
    expect(foxes(a)).toBe(success ? 0 : 1);
    expect(a.text().includes(REMOVED)).toBe(success);
    a.shown.unmount();
  });

  it("D12 the plain words from 'please try again', then that chat's row again in a newer list", async () => {
    const a = await app();
    await a.open();
    const answer = a.held(REMOVE, failed);
    await a.remove();
    await a.press("Back");
    a.good(LIST, { items: [OWL] });
    answer();
    await a.shown.pass(200);
    expect(a.text()).toContain(REMOVED);
    a.good(LIST, { items: [FOX, OWL] });
    await a.catchUp();
    expect(a.text()).not.toContain(REMOVED);
    expect(foxes(a)).toBe(1);
    a.shown.unmount();
  });

  it("D13 closed by a list without the friend: the next list with the friend shows it", async () => {
    const a = await app();
    await a.open();
    a.good(LIST, { items: [OWL] });
    await a.catchUp();
    expect(a.text()).toContain(CHAT_GONE_TEXT);
    expect(foxes(a)).toBe(0);
    a.good(LIST, { items: [FOX, OWL] });
    await a.catchUp();
    expect(foxes(a)).toBe(1);
    a.shown.unmount();
  });
});

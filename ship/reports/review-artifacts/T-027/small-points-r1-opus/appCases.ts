import { UpdateNotice } from "../src/session/updateNotice";
import { UpdateContext } from "../src/ui/updateContext";

const ok = () => new Response(null, { status: 204 });
const failed = () => jsonResponse({ error: "internal" }, 503);
const HISTORY = `GET /v1/friendships/${FRIENDSHIP}/messages`;
const POST = `POST /v1/friendships/${FRIENDSHIP}/messages`;
const LOST = errorText("internal");
const REFUSED = errorText("rate_limited");
const NEW_FOX = { ...FOX, id: "fshp_HHHHHHHHHHHHHHHHHHHHHH" };
const ABC = { items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] };
type App = Awaited<ReturnType<typeof app>>;
const late = (id = "late") => mockSockets.at(-1)!.onEvent({ type: "chat.message", message: makeMessage(id, "2026-12-25T00:00:00.000Z", FRIEND) });
const row = (a: App) => a.text().replaceAll(REMOVED, "").replaceAll(UNKNOWN, "").includes("calm_fox");
/** The socket opens again: the friends and the open chat are read again. */
const reread = async (a: App) => {
  const reads = a.sent(HISTORY).length;
  mockSockets.at(-1)!.onStatus("open");
  await a.shown.pass(200);
  expect(a.sent(HISTORY).length).toBeGreaterThan(reads);
};
const times = (a: App, words: string) => a.text().split(words).length - 1;

describe("the line of the history", () => {
  it("H1 goes after a good read, and a silent read that fails later says nothing", async () => {
    const a = await app();
    a.no(HISTORY, 503);
    await a.open();
    late();
    await a.shown.pass(50);
    expect(times(a, LOST)).toBe(1);
    a.good(HISTORY, ABC);
    await reread(a);
    expect(times(a, LOST)).toBe(0);
    expect(a.text()).toContain("hello abc");
    expect(a.text()).toContain("hello late");
    a.no(HISTORY, 503);
    await reread(a);
    expect(times(a, LOST)).toBe(0);
    a.shown.unmount();
  });

  it("H2 stays over an event and a failed silent read, until a good one", async () => {
    const a = await app();
    a.no(HISTORY, 503);
    await a.open();
    late();
    await reread(a);
    await reread(a);
    expect(times(a, LOST)).toBe(1);
    a.shown.unmount();
  });

  it("H3 an older good answer after a newer failure ends it", async () => {
    const a = await app();
    const older = a.held(HISTORY, () => jsonResponse(ABC));
    await a.open();
    a.no(HISTORY, 503);
    await reread(a);
    older();
    await a.shown.pass(100);
    expect(a.text()).toContain("hello abc");
    expect(times(a, LOST)).toBe(0);
    a.shown.unmount();
  });

  it("H4 is not there in the next chat, nor when the chat is opened again and read", async () => {
    const a = await app();
    a.no(HISTORY, 503);
    await a.open();
    late();
    await a.shown.pass(50);
    await a.press("Back");
    await a.open("quiet_owl");
    expect(times(a, LOST)).toBe(0);
    await a.press("Back");
    a.good(HISTORY, ABC);
    await a.open();
    expect(times(a, LOST)).toBe(0);
    a.shown.unmount();
  });

  it("H5 a chat that came back: the line goes with the good read", async () => {
    const a = await app();
    await a.open();
    a.held(REMOVE, ok);
    await a.remove();
    a.no(HISTORY, 404);
    a.no(LIST, 503);
    mockSockets.at(-1)!.onStatus("open");
    await a.shown.pass(200);
    await a.press("Back");
    a.no(HISTORY, 503);
    await a.open();
    expect(times(a, LOST)).toBeGreaterThan(0);
    a.good(LIST, { items: [FOX, OWL] });
    a.good(HISTORY, ABC);
    await a.catchUp();
    expect(a.text()).toContain("hello abc");
    expect(times(a, LOST)).toBe(0);
    a.shown.unmount();
  });

  it("H6 a failed message is seen with every state of the history, and its line lasts", async () => {
    const a = await app();
    await a.open();
    a.held(POST, () => jsonResponse({ error: "rate_limited" }, 429))();
    await a.type("one");
    await a.press("Send");
    expect(times(a, REFUSED)).toBe(1);
    late();
    await a.shown.pass(50);
    a.no(HISTORY, 503);
    await reread(a);
    expect(times(a, REFUSED)).toBe(1);
    expect(a.text()).toContain("hello late");
    a.shown.unmount();
  });

  it.each([false, true])("H7 an app that was too old: the history is read again or its loss is said (a message came meanwhile: %s)", async (message) => {
    const s = server();
    const notice = new UpdateNotice(async () => undefined);
    const api = new ApiClient({
      baseUrl: ORIGIN, getToken: () => null, onUnauthorized: () => undefined, onTooOld: () => notice.refused(),
      fetchImpl: (async (url: string, init: RequestInit) => (old ? jsonResponse({ error: "client_too_old" }, 403) : (reads += 1, jsonResponse(ABC)))) as unknown as typeof fetch,
    });
    let old = true;
    let reads = 0;
    void s;
    const bus = new EventBus();
    const chat = React.createElement(ChatScreen, { api: api.forSession(sessionOf("A").sessionToken), me: ME, friendship: FOX as never, bus, onBack: jest.fn(), onBlocked: jest.fn() });
    const shown = mount(React.createElement(UpdateContext.Provider, { value: notice }, chat));
    await shown.pass(50);
    expect(shown.text()).toContain(errorText("client_too_old"));
    if (message) bus.publish({ type: "chat.message", message: makeMessage("late", "2026-12-25T00:00:00.000Z", FRIEND) } as never);
    await shown.pass(50);
    expect(shown.text()).toContain(errorText("client_too_old")); // still refused
    old = false;
    notice.front();
    await shown.pass(100);
    console.log("SEEN H7", message, JSON.stringify({ reads, abc: shown.text().includes("hello abc"), line: shown.text().includes(errorText("client_too_old")) }));
    expect(shown.text()).toContain("hello abc");
    shown.unmount();
  });
});

describe("the words on Friends", () => {
  /** The chat closes by a 404 of its history after an unclear removal, while an older read of the friends is out. */
  const closedWithOlder = async (a: App) => {
    a.no(REMOVE, 503);
    await a.open();
    await a.remove();
    a.no(LIST, 503);
    const before = a.held(LIST, () => jsonResponse({ items: [FOX, OWL] }));
    a.no(HISTORY, 404);
    mockSockets.at(-1)!.onStatus("open");
    await a.shown.pass(200);
    return before;
  };

  it("W1 an older list keeps them; a newer one with the friend takes them, a newer one without keeps them", async () => {
    for (const back of [true, false]) {
      const a = await app();
      const before = await closedWithOlder(a);
      expect(a.text()).toContain(REMOVED);
      before();
      await a.shown.pass(200);
      console.log("SEEN W1 row beside the words:", row(a), a.text().includes(REMOVED));
      expect(a.text()).toContain(REMOVED);
      a.good(LIST, { items: back ? [FOX, OWL] : [OWL] });
      await a.catchUp();
      expect(a.text().includes(REMOVED)).toBe(!back);
      expect(row(a)).toBe(back);
      a.shown.unmount();
    }
  });

  it("W2 a newer answer first, the older one last: nothing changes", async () => {
    const a = await app();
    a.no(REMOVE, 503);
    await a.open();
    await a.remove();
    const before = a.held(LIST, () => jsonResponse({ items: [FOX, OWL] }));
    a.no(HISTORY, 404);
    mockSockets.at(-1)!.onStatus("open");
    a.good(LIST, { items: [OWL] });
    await a.shown.pass(200);
    before();
    await a.shown.pass(200);
    expect(a.text()).toContain(REMOVED);
    expect(row(a)).toBe(false);
    a.shown.unmount();
  });

  it("W3 an older list with a NEW friendship takes them at once", async () => {
    const a = await app();
    a.no(REMOVE, 503);
    await a.open();
    await a.remove();
    a.no(LIST, 503);
    const before = a.held(LIST, () => jsonResponse({ items: [NEW_FOX, OWL] }));
    a.no(HISTORY, 404);
    mockSockets.at(-1)!.onStatus("open");
    await a.shown.pass(200);
    before();
    await a.shown.pass(200);
    expect(a.text()).not.toContain(REMOVED);
    a.shown.unmount();
  });

  /** Words by an unclear removal, the friend shows again. */
  const saidThenBack = async (a: App, moved = false) => {
    await a.open();
    const first = a.held(REMOVE, ok);
    await a.remove();
    await a.press("Back");
    a.good(LIST, { items: [OWL] });
    await a.shown.pass(SAFETY_ANSWER_LIMIT_MS);
    expect(a.text()).toContain(REMOVED);
    if (moved) {
      await a.tab("Settings");
      await a.tab("Friends");
    }
    a.good(LIST, { items: [FOX, OWL] });
    await a.catchUp();
    expect(a.text()).not.toContain(REMOVED);
    return first;
  };

  it.each(["first", "second"])("W4 two requests, the %s answers first: one success, one saying", async (order) => {
    const a = await app();
    const first = await saidThenBack(a);
    await a.open();
    const second = a.held(REMOVE, ok);
    await a.remove();
    await a.press("Back");
    a.good(LIST, { items: [OWL] });
    (order === "first" ? first : second)();
    await a.shown.pass(200);
    expect(a.text()).toContain(REMOVED);
    await a.tab("Settings");
    await a.tab("Friends");
    expect(a.text()).not.toContain(REMOVED);
    (order === "first" ? second : first)();
    await a.shown.pass(200);
    expect(a.text()).not.toContain(REMOVED);
    expect(row(a)).toBe(false);
    a.shown.unmount();
  });

  it("W5 a second try that is refused says its failure and not the plain words, a list without them stays silent", async () => {
    const a = await app();
    await saidThenBack(a);
    await a.open();
    const second = a.held(REMOVE, () => jsonResponse({ error: "rate_limited" }, 429));
    await a.remove();
    await a.press("Back");
    second();
    await a.shown.pass(200);
    expect(a.text()).toContain(REFUSED);
    expect(a.text()).not.toContain(REMOVED);
    a.shown.unmount();
  });

  it("W6 a second try that stays unclear is answered by the list again", async () => {
    const a = await app();
    await saidThenBack(a);
    await a.open();
    const second = a.held(REMOVE, failed);
    await a.remove();
    await a.press("Back");
    a.good(LIST, { items: [OWL] });
    second();
    await a.shown.pass(200);
    expect(a.text()).toContain(REMOVED);
    expect(times(a, REMOVED)).toBe(1);
    a.shown.unmount();
  });

  it("W7 the person moved on, the friend shows again, and the same removal succeeds late", async () => {
    const a = await app();
    const first = await saidThenBack(a, true);
    expect(row(a)).toBe(true);
    first();
    await a.shown.pass(200);
    console.log("SEEN W7", JSON.stringify({ row: row(a), words: a.text().includes(REMOVED) }));
    expect(row(a)).toBe(false);
    a.shown.unmount();
  });

  it("W8 screens built again: the words are not said again, and a late success after that is silent", async () => {
    const a = await app(true);
    await a.open();
    const first = a.held(REMOVE, ok);
    await a.remove();
    await a.press("Back");
    a.good(LIST, { items: [OWL] });
    await a.shown.pass(SAFETY_ANSWER_LIMIT_MS);
    expect(a.text()).toContain(REMOVED);
    await a.again();
    expect(a.text()).not.toContain(REMOVED);
    first();
    await a.shown.pass(200);
    expect(a.text()).not.toContain(REMOVED);
    a.shown.unmount();
  });

  it("W9 an ordinary success keeps its words over old and newer lists with that friendship", async () => {
    const a = await app();
    await a.open();
    const old = a.held(LIST, () => jsonResponse({ items: [FOX, OWL] }));
    await a.catchUp();
    await a.remove();
    old();
    await a.shown.pass(100);
    await a.catchUp(); // the server still lists FOX
    expect(a.text()).toContain(REMOVED);
    expect(row(a)).toBe(false);
    a.shown.unmount();
  });

  it("W10 both the old and a new friendship in one list: no words, and no endless drawing", async () => {
    const a = await app();
    const before = await closedWithOlder(a);
    before();
    a.good(LIST, { items: [FOX, NEW_FOX, OWL] });
    await a.catchUp();
    expect(a.text()).not.toContain(REMOVED);
    a.shown.unmount();
  });

  it("W11 with the sign-in over, nothing is said by a late success", async () => {
    const a = await app(true);
    const first = await saidThenBack(a);
    a.scope!.close();
    first();
    await a.shown.pass(200);
    expect(a.text()).not.toContain(REMOVED);
    expect(removalsOf(a.scope!).size).toBe(0);
    a.shown.unmount();
  });

  it("W12 the very next list after the chat closed, holding the friend, takes the words", async () => {
    const a = await app();
    a.no(REMOVE, 503);
    await a.open();
    await a.remove();
    a.no(HISTORY, 404);
    mockSockets.at(-1)!.onStatus("open");
    await a.shown.pass(200);
    expect(a.sent(HISTORY).length).toBeGreaterThan(1);
    expect(row(a)).toBe(true);
    expect(a.text()).not.toContain(REMOVED);
    a.shown.unmount();
  });
});

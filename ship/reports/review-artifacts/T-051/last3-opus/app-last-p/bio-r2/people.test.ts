// Review only, round 2: unknown questions, the friends in every order, and what 5bc63404 joins.
import { A, B, FOX, FRIEND, ME, WITH_A, friendship, makeRequest, world, type World } from "./kit";
import { parseServerFrame } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/src/events/serverEvents";
import { ApiClient } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/src/api/client";
import { FriendshipList, FriendRequestList } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/src/api/endpoints";
import { parseServerData } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/src/serverData";

let w: World | null = null;
const start = async (options?: Parameters<typeof world>[0]) => {
  w = world(options);
  await w.app.pass();
  return w;
};
beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  w?.app.unmount();
  w = null;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("unknown ids, and real mistakes of the server", () => {
  const event = (type: string, request: object, more: object = {}) =>
    parseServerFrame(JSON.stringify({ v: 1, eventId: "evt_AAAAAAAAAAAAAAAAAAAAAA", occurredAt: "2026-12-25T10:00:00.000Z", type, request, ...more }));
  const strange = { ...makeRequest({ from: A }), introPromptId: "ask_dream" };
  it("events", () => {
    for (const type of ["friend.request.received", "friend.request.updated"]) {
      expect(event(type, makeRequest({ from: A })).kind).toBe("event"); // the frame itself is right
      expect(event(type, strange).kind).toBe("event");
      expect(event(type, { ...strange, later: 1 }, { more: 1 }).kind).toBe("event");
      expect(event(type, { ...strange, from: "nobody" }).kind).toBe("ignored");
      expect(event(type, { ...strange, status: "odd" }).kind).toBe("ignored");
      expect(event(type, { ...strange, introPromptId: 7 }).kind).toBe("ignored");
      expect(event(type, { ...makeRequest({ from: A }), introLanguage: "en" }).kind).toBe("ignored");
      expect(event(type, strange, { eventId: "x" }).kind).toBe("ignored");
      expect(event(type, strange, { v: 2 }).kind).toBe("update_required");
    }
    expect(event("chat.message", strange).kind).toBe("ignored");
  });
  it("openers", () => {
    const read = (opener: unknown) => {
      const got = parseServerData(FriendshipList, { items: [FOX, { ...WITH_A, opener }] });
      return got.ok ? (got.data.items[1]!.opener ?? "none") : "refused";
    };
    expect(read({ askedBy: A, introPromptId: "ask_tea" })).toEqual({ askedBy: A, introPromptId: "ask_tea" });
    expect(read({ askedBy: A, introPromptId: "ask_dream" })).toBe("none");
    expect(read({ askedBy: A, introPromptId: "constructor" })).toBe("none");
    expect(read({ askedBy: A, introPromptId: "hi_connect" })).toBe("none");
    expect(read({ askedBy: A, introPromptId: "ask_tea", later: 1 })).toEqual({ askedBy: A, introPromptId: "ask_tea" });
    expect(read({ askedBy: "nobody", introPromptId: "ask_tea" })).toBe("refused");
    expect(read(null)).toBe("refused");
    expect(read("ask_tea")).toBe("refused");
    expect(parseServerData(FriendRequestList, { items: [{ ...strange, status: "odd" }] }).ok).toBe(false);
  });
  it("an opener that neither of the two asked is not shown (friends.ts)", async () => {
    const now = await start({ own: { friends: [friendship("fshp_YYYYYYYYYYYYYYYYYYYYYY", A, "quiet_owl", { askedBy: B, introPromptId: "ask_tea" })] } });
    await now.press("quiet_owl");
    expect(now.app.text()).not.toContain("asked:");
  });
});

describe("the friends in every order", () => {
  it("400 random orders of two acceptances, held lists, tabs and words: no chat of a friend closes, no word is lost, all are listed", async () => {
    let seed = 32;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    let opened = 0;
    for (let run = 0; run < 400; run += 1) {
      const now = await start();
      now.hold.add("GET /v1/friendships");
      await now.press("Requests", 0, 0);
      const steps: string[] = [];
      let typed: string | null = null;
      const flushOne = async () => {
        const waiting = now.held.splice(0);
        if (waiting.length === 0) return;
        const [one] = waiting.splice(rnd(waiting.length), 1);
        now.held.unshift(...waiting);
        one!.answer(rnd(2) === 0 ? one!.then : await one!.now());
        await now.app.pass();
      };
      for (let step = 0; step < 14; step += 1) {
        const what = rnd(6);
        if (what <= 1 && now.buttons("Accept").length > 0) {
          steps.push("accept");
          await now.press("Accept", rnd(now.buttons("Accept").length), 0);
        } else if (what === 2 && now.field("Message") === undefined) {
          const tab = ["Friends", "Requests"][rnd(2)]!;
          steps.push(tab);
          await now.press(tab, 0, 0);
        } else if (what === 3 && now.field("Message") !== undefined && typed === null) {
          typed = "half a sentence";
          opened += 1;
          steps.push("type");
          await now.type("Message", typed);
        } else {
          steps.push("answer");
          await flushOne();
        }
        if (typed !== null && now.field("Message") !== typed) throw new Error(`run ${run}: words lost after ${steps.join(", ")}: ${now.app.text()}`);
        if (now.app.text().includes("no longer available")) throw new Error(`run ${run}: chat closed after ${steps.join(", ")}`);
      }
      while (now.held.length > 0) await flushOne();
      if (now.field("Message") !== undefined) await now.press("Back", 0, 0);
      while (now.held.length > 0) await flushOne();
      await now.press("Friends", 0, 0);
      for (const one of now.server.friends) if (!now.app.text().includes(String(one.friendHandle))) throw new Error(`run ${run}: ${String(one.friendHandle)} missing after ${steps.join(", ")}: ${now.app.text()}`);
      now.app.unmount();
    }
    w = null;
    expect(opened).toBeGreaterThan(50);
  }, 120_000);
});

describe("the profile of somebody, joined", () => {
  const card = (more: object = {}) => ({ accountId: A, handle: "quiet_owl", interests: ["chess"], languages: ["ur"], ...more });
  const open = async (more: object = {}, profile: object = {}) => {
    const now = await start({ profile: profile as never, own: { discovery: [card(more)] } });
    await now.press("Find friends");
    await now.press("Urdu");
    await now.press("Browse");
    await now.press(now.app.drawn().find(({ props, words }) => typeof props.onPress === "function" && props.label === undefined && words.includes("quiet_owl"))!.words);
    return now;
  };
  it("nothing in common, no bio: one tap sends the first hello, once", async () => {
    const now = await open();
    expect(now.app.text()).not.toContain("In their own words");
    expect(now.app.text()).not.toContain("You both");
    expect(now.app.text()).toContain("Hi! I'd like to connect");
    await now.press("Send friend request");
    expect(now.server.sentRequests).toEqual([{ to: A, introPromptId: "hi_connect" }]);
    expect(now.app.text()).toContain("Friend request sent.");
    expect(now.app.problems).toEqual([]);
  });
  it("a bio, other words, then a question: each sends what is chosen", async () => {
    const now = await open({ bio: "tea, books", languages: ["en"] });
    const text = now.app.text();
    expect(text.indexOf("In their own words")).toBeLessThan(text.indexOf("tea, books"));
    expect(text).toContain("You both speak English");
    await now.press("Choose other words");
    expect(now.app.text()).not.toContain("voice chat once we're friends"); // `voice_later` while calls are off
    await now.press("We both speak English!");
    await now.press("Send friend request");
    await now.press("Ask a question");
    await now.press("Which day of the year do you look forward to?");
    await now.press("Send");
    expect(now.server.sentRequests).toEqual([{ to: A, introPromptId: "same_language", introLanguage: "en" }, { to: A, introPromptId: "ask_day" }]);
    expect(now.app.problems).toEqual([]);
  });
  it("no own interests: a hello is there all the same", async () => {
    const now = await open({}, { interests: [] });
    await now.press("Send friend request");
    expect(now.server.sentRequests).toHaveLength(1);
  });
  it("a bio of 320 line breaks and signs of an earlier rule is shown as one text and breaks nothing", async () => {
    const now = await open({ bio: `\u202e${"\n".repeat(318)}x` });
    expect(now.app.text()).toContain("In their own words");
    expect(now.buttons("Send friend request")).toHaveLength(1);
  });
});
void [ApiClient, FRIEND, ME];

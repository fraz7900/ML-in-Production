// Review only: late answers, T-055 b3 and b4, with the real React. Every answer of the server is held until the test gives it.
import { mount } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/test-support/realApp/mount"; // first
import * as React from "react";

import { ApiClient } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/src/api/client";
import { SignedInApp } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/src/SignedInApp";
import { FRIEND, FRIENDSHIP, ME, TOKEN, jsonResponse, makeRequest } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/test-support/fixtures";
import { sessionOf } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/test-support/storageFakes";

const A = "acct_FFFFFFFFFFFFFFFFFFFFFF";
const B = "acct_HHHHHHHHHHHHHHHHHHHHHH";
const CATALOG = { interests: ["music"], languages: ["en"] };
const friendship = (id: string, friend: string, friendHandle: string, asked = true) => ({
  id, friend, friendHandle, since: "2026-12-25T10:00:00.000Z", ...(asked ? { opener: { askedBy: friend, introPromptId: "ask_tea" } } : {}),
});
const FOX = friendship(FRIENDSHIP, FRIEND, "calm_fox", false);
const WITH_A = friendship("fshp_YYYYYYYYYYYYYYYYYYYYYY", A, "quiet_owl");
const WITH_B = friendship("fshp_ZZZZZZZZZZZZZZZZZZZZZZ", B, "slow_hare");

function world() {
  const held: { line: string; body: Record<string, unknown>; give: (body: unknown, status?: number) => void }[] = [];
  const hold = new Set<string>();
  const requests = [
    makeRequest({ id: "freq_AAAAAAAAAAAAAAAAAAAAAA", from: A, introPromptId: "ask_tea" }),
    makeRequest({ id: "freq_BBBBBBBBBBBBBBBBBBBBBB", from: B, introPromptId: "ask_song", createdAt: "2026-12-15T10:00:00.000Z" }),
  ];
  let friends = [FOX];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const line = `${init.method ?? "GET"} ${url.slice("https://api.example.test".length).split("?")[0]}`;
    const body = init.body === undefined ? {} : JSON.parse(init.body as string);
    if ([...hold].some((one) => line.startsWith(one))) {
      return await new Promise<Response>((give) => held.push({ line, body, give: (answer, status = 200) => give(jsonResponse(answer, status)) }));
    }
    if (line === "GET /v1/catalog") return jsonResponse(CATALOG);
    if (line === "GET /v1/me/profile") return jsonResponse({ accountId: ME, handle: "me_here", ...CATALOG, bio: "first words" });
    if (line === "GET /v1/friend-requests") return jsonResponse({ items: requests });
    if (line === "GET /v1/friendships") return jsonResponse({ items: friends });
    if (line.endsWith("/actions")) {
      const one = requests.find(({ id }) => id === body.requestId)!;
      friends = [...friends, one.from === A ? WITH_A : WITH_B];
      return jsonResponse({ ...one, status: "accepted" });
    }
    if (line.endsWith("/messages")) return jsonResponse({ items: [] });
    throw new Error(`no answer for ${line}`);
  }) as unknown as typeof fetch;
  const session = sessionOf("A", ME);
  const api = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl });
  let setCover!: (cover: React.ReactNode) => void;
  function Host() {
    const [cover, set] = React.useState<React.ReactNode>(null);
    setCover = set;
    return React.createElement(SignedInApp, { api, session: session, wsOrigin: "wss://api.example.test", onSignOut: jest.fn(), cover });
  }
  const app = mount(React.createElement(Host));
  const press = async (label: string, nth = 0) => {
    const all = app.drawn().filter(({ props, words }) => typeof props.onPress === "function" && props.label === undefined && words === label);
    if (all[nth] === undefined) throw new Error(`no button "${label}" in: ${app.text()}`);
    all[nth]!.props.onPress!();
    await app.pass();
  };
  const type = async (label: string, value: string) => {
    app.find(`field "${label}"`, ({ props }) => props.label === label && typeof props.onChangeText === "function").props.onChangeText?.(value);
    await app.pass();
  };
  return { app, held, hold, press, type, cover: (on: boolean) => setCover(on ? React.createElement("Text" as never, null, "COVER") : null) };
}
let now: ReturnType<typeof world>;
beforeEach(async () => {
  jest.useFakeTimers();
  now = world();
  await now.app.pass();
});
afterEach(() => {
  now.app.unmount();
  jest.useRealTimers();
  jest.restoreAllMocks();
});
const CARD = { accountId: ME, handle: "me_here", ...CATALOG, bio: "second words" };
const shownBio = () => now.app.drawn().find(({ props }) => props.label === "About you")?.props.value;

it("words typed while the first saving is on its way are not thrown away by its answer", async () => {
  const { press, type, held, hold, app } = now;
  await press("Settings");
  await press("Edit your profile");
  await type("About you", "second words");
  hold.add("PUT /v1/me/profile");
  await press("Save profile");
  await type("About you", "second words, and a third sentence");
  held[0]!.give(CARD);
  await app.pass();
  expect(shownBio()).toBe("second words, and a third sentence");
});

it("the answer to a saving that was left does not close the form that was opened after it", async () => {
  const { press, type, held, hold, app } = now;
  await press("Settings");
  await press("Edit your profile");
  await type("About you", "second words");
  hold.add("PUT /v1/me/profile");
  await press("Save profile");
  await press("Back");
  await press("Edit your profile");
  await type("About you", "quite another text");
  held[0]!.give(CARD);
  await app.pass();
  expect(shownBio()).toBe("quite another text");
});

it("two questions accepted one after the other: a late list does not close the chat of a friend who is there", async () => {
  const { press, type, held, hold, app } = now;
  await press("Requests");
  hold.add("GET /v1/friendships");
  await press("Accept"); // A: two reads of the friends go out
  const forA = held.length;
  await press("Accept"); // B (A's row is gone): two more
  expect(held.length).toBeGreaterThan(forA);
  for (const one of held.slice(forA)) one.give({ items: [FOX, WITH_A, WITH_B] });
  await app.pass();
  const opened = app.text();
  expect(opened).toContain("asked:");
  hold.clear();
  await type("Message", "half a sentence");
  for (const one of held.slice(0, forA)) one.give({ items: [FOX, WITH_A] }); // what was true before the second acceptance
  await app.pass();
  expect(app.text()).toContain("asked:");
  expect(app.drawn().some(({ props }) => props.value === "half a sentence")).toBe(true);
});

it("a question accepted, left for another tab and back before the answer: what opens", async () => {
  const { press, held, hold, app } = now;
  await press("Requests");
  hold.add("POST /v1/friend-requests/");
  await press("Accept");
  await press("Friends");
  await press("calm_fox");
  held[0]!.give({ ...makeRequest({ id: "freq_AAAAAAAAAAAAAAAAAAAAAA", from: A, introPromptId: "ask_tea" }), status: "accepted" });
  await app.pass();
  expect(app.text()).toContain("calm_fox");
  expect(app.text()).not.toContain("quiet_owl asked:");
});

describe("the builder's three guards again, with an answer of its own for each of the two reads of the friends", () => {
  const accept = async () => {
    await now.press("Requests");
    now.hold.add("GET /v1/friendships");
    await now.press("Accept");
    expect(now.held.length).toBe(2);
  };
  const answer = async () => {
    for (const one of now.held) one.give({ items: [FOX, WITH_A] });
    await now.app.pass();
  };
  it("opens the chat when nothing came between", async () => {
    await accept();
    await answer();
    expect(now.app.text()).toContain("quiet_owl asked:");
  });
  it("another tab came between", async () => {
    await accept();
    await now.press("Settings");
    await answer();
    expect(now.app.text()).not.toContain("asked:");
  });
  it("another tab and back came between", async () => {
    await accept();
    await now.press("Settings");
    await now.press("Requests");
    await answer();
    expect(now.app.text()).not.toContain("asked:");
  });
  it("another chat came between", async () => {
    await accept();
    await now.press("Friends");
    await now.press("calm_fox");
    await answer();
    expect(now.app.text()).not.toContain("asked:");
  });
  it("a cover came between, and goes again", async () => {
    await accept();
    now.cover(true);
    await now.app.pass();
    await answer();
    now.cover(false);
    await now.app.pass();
    expect(now.app.text()).not.toContain("asked:");
  });
});

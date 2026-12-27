import { mount } from "../test-support/realApp/mount"; // first: it settles which React the rest gets
import { renderIntro } from "@yaarian/shared";
import * as React from "react";

import { ApiClient } from "../src/api/client";
import { ReadableFriendRequest } from "../src/api/endpoints";
import { ProfileSetupScreen } from "../src/screens/ProfileSetupScreen";
import { ProfileScreen } from "../src/screens/ProfileScreen";
import { RequestsScreen } from "../src/screens/RequestsScreen";
import { SignedInApp } from "../src/SignedInApp";
import { EventBus } from "../src/events/bus";
import { FRIEND, FRIENDSHIP, ME, TOKEN, jsonResponse, makeRequest } from "../test-support/fixtures";
import { sessionOf } from "../test-support/storageFakes";

const OTHER = "acct_FFFFFFFFFFFFFFFFFFFFFF";
const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const CATALOG = { interests: ["music"], languages: ["en"] };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = async (app: ReturnType<typeof mount>) => {
  await app.pass(0);
};

function makeSignedInWorld({
  failFriendsOnAccept = false,
  holdFriendsOnAccept = false,
  omitAcceptedFriend = false,
  failMyProfile = false,
  introPromptId = "ask_tea",
}: {
  failFriendsOnAccept?: boolean;
  holdFriendsOnAccept?: boolean;
  omitAcceptedFriend?: boolean;
  failMyProfile?: boolean;
  introPromptId?: string;
} = {}) {
  const heldFriends: { resolve: (body: unknown) => void }[] = [];
  let accepted = false;
  const request = makeRequest({ id: "freq_AAAAAAAAAAAAAAAAAAAAAA", from: OTHER, introPromptId: introPromptId as never });
  const otherFriendship = {
    id: "fshp_YYYYYYYYYYYYYYYYYYYYYY",
    friend: OTHER,
    friendHandle: "quiet_owl",
    since: "2026-12-25T10:00:00.000Z",
    ...(introPromptId.startsWith("ask_") ? { opener: { askedBy: OTHER, introPromptId } } : {}),
  };
  const baseFriend = {
    id: FRIENDSHIP,
    friend: FRIEND,
    friendHandle: "calm_fox",
    since: "2026-12-01T10:00:00.000Z",
  };
  let requests = [request];

  const fetchImpl = (async (url: string, init: RequestInit) => {
    const path = url.slice(ORIGINS.http.length).split("?")[0]!;
    const method = init.method ?? "GET";
    if (path === "/v1/catalog") return jsonResponse(CATALOG);
    if (path === "/v1/me/profile") {
      return failMyProfile
        ? jsonResponse({ error: "internal" }, 500)
        : jsonResponse({ accountId: ME, handle: "me_here", ...CATALOG });
    }
    if (path === "/v1/friend-requests" && method === "GET") return jsonResponse({ items: requests });
    if (path.endsWith("/actions") && method === "POST") {
      accepted = true;
      requests = [{ ...request, status: "accepted" }];
      return jsonResponse(requests[0]);
    }
    if (path === "/v1/friendships" && method === "GET") {
      if (accepted && failFriendsOnAccept) return jsonResponse({ error: "internal" }, 500);
      if (accepted && holdFriendsOnAccept) {
        return await new Promise<Response>((res) => heldFriends.push({ resolve: (body) => res(jsonResponse(body)) }));
      }
      return jsonResponse({ items: accepted && !omitAcceptedFriend ? [baseFriend, otherFriendship] : [baseFriend] });
    }
    if (path.endsWith("/messages")) return jsonResponse({ items: [] });
    throw new Error(`unexpected ${method} ${path}`);
  }) as unknown as typeof fetch;

  const api = new ApiClient({ baseUrl: ORIGINS.http, getToken: () => TOKEN, fetchImpl });
  const resolveAllFriends = (body: unknown) => {
    expect(heldFriends.length).toBeGreaterThanOrEqual(1);
    for (const one of heldFriends) one.resolve(body);
  };
  return { api, heldFriends, resolveAllFriends, baseFriend, otherFriendship };
}

const press = async (app: ReturnType<typeof mount>, label: string) => {
  const found = app.find(`button "${label}"`, ({ props, words }) => typeof props.onPress === "function" && (props.label ?? words) === label);
  (found.props.onPress as (() => void) | undefined)?.();
  await flush(app);
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("landing in chat after accepting a question", () => {
  it("stays on Requests with no acceptance error when friends cannot be read after accept", async () => {
    const { api } = makeSignedInWorld({ failFriendsOnAccept: true });
    const app = mount(
      React.createElement(SignedInApp, { api, session: sessionOf("A", ME), wsOrigin: ORIGINS.ws, onSignOut: jest.fn() }),
    );
    await flush(app);
    await press(app, "Requests");
    await press(app, "Accept");
    expect(app.text()).toContain("No requests waiting.");
    expect(app.text()).not.toContain("asked:");
    expect(app.text()).not.toContain("Something went wrong");
    app.unmount();
  });

  it("stays on Requests with no acceptance error when a hello is accepted", async () => {
    const { api } = makeSignedInWorld({ introPromptId: "hi_connect" });
    const app = mount(
      React.createElement(SignedInApp, { api, session: sessionOf("A", ME), wsOrigin: ORIGINS.ws, onSignOut: jest.fn() }),
    );
    await flush(app);
    await press(app, "Requests");
    await press(app, "Accept");
    expect(app.text()).toContain("No requests waiting.");
    expect(app.text()).not.toContain("quiet_owl");
    expect(app.text()).not.toContain("asked:");
    app.unmount();
  });

  it("rejects a known prompt with an unexpected placeholder value", () => {
    const bad = { ...makeRequest({ id: "freq_AAAAAAAAAAAAAAAAAAAAAA", from: OTHER, introPromptId: "ask_tea" }), introLanguage: "en" };
    expect(ReadableFriendRequest.safeParse(bad).success).toBe(false);
  });

  it("does not open chat when the person switches tab before friends arrive", async () => {
    const { api, resolveAllFriends, otherFriendship } = makeSignedInWorld({ holdFriendsOnAccept: true });
    const app = mount(
      React.createElement(SignedInApp, { api, session: sessionOf("A", ME), wsOrigin: ORIGINS.ws, onSignOut: jest.fn() }),
    );
    await flush(app);
    await press(app, "Requests");
    await press(app, "Accept");
    await press(app, "Settings");
    resolveAllFriends({ items: [otherFriendship] });
    await flush(app);
    expect(app.text()).toContain("Settings");
    expect(app.text()).not.toContain("asked:");
    app.unmount();
  });

  it("does not open chat when the person switches tab and back before friends arrive", async () => {
    const { api, resolveAllFriends, otherFriendship } = makeSignedInWorld({ holdFriendsOnAccept: true });
    const app = mount(
      React.createElement(SignedInApp, { api, session: sessionOf("A", ME), wsOrigin: ORIGINS.ws, onSignOut: jest.fn() }),
    );
    await flush(app);
    await press(app, "Requests");
    await press(app, "Accept");
    await press(app, "Settings");
    await press(app, "Requests");
    resolveAllFriends({ items: [otherFriendship] });
    await flush(app);
    expect(app.text()).toContain("Requests");
    expect(app.text()).not.toContain("asked:");
    app.unmount();
  });

  it("does not open chat when the person opens another chat before friends arrive", async () => {
    const { api, resolveAllFriends, baseFriend, otherFriendship } = makeSignedInWorld({ holdFriendsOnAccept: true });
    const app = mount(
      React.createElement(SignedInApp, { api, session: sessionOf("A", ME), wsOrigin: ORIGINS.ws, onSignOut: jest.fn() }),
    );
    await flush(app);
    await press(app, "Requests");
    await press(app, "Accept");
    await press(app, "Friends");
    await press(app, "calm_fox");
    resolveAllFriends({ items: [baseFriend, otherFriendship] });
    await flush(app);
    expect(app.text()).toContain("calm_fox");
    expect(app.text()).not.toContain("asked:");
    app.unmount();
  });

  it("does not open chat when a cover appears before friends arrive", async () => {
    const { api, resolveAllFriends, otherFriendship } = makeSignedInWorld({ holdFriendsOnAccept: true });
    let setCover!: (node: React.ReactNode) => void;
    function Host() {
      const [cover, set] = React.useState<React.ReactNode>(null);
      setCover = set;
      return React.createElement(SignedInApp, { api, session: sessionOf("A", ME), wsOrigin: ORIGINS.ws, onSignOut: jest.fn(), cover });
    }
    const app = mount(React.createElement(Host));
    await flush(app);
    await press(app, "Requests");
    await press(app, "Accept");
    setCover(React.createElement("Text" as never, null, "COVER"));
    await flush(app);
    resolveAllFriends({ items: [otherFriendship] });
    await flush(app);
    setCover(null);
    await flush(app);
    expect(app.text()).not.toContain("quiet_owl asked:");
    app.unmount();
  });

  it("opens nothing and throws nothing when the accepted friend is not in the list yet", async () => {
    const { api } = makeSignedInWorld({ omitAcceptedFriend: true });
    const app = mount(
      React.createElement(SignedInApp, { api, session: sessionOf("A", ME), wsOrigin: ORIGINS.ws, onSignOut: jest.fn() }),
    );
    await flush(app);
    await press(app, "Requests");
    await press(app, "Accept");
    expect(app.text()).toContain("No requests waiting.");
    expect(app.text()).not.toContain("asked:");
    expect(app.problems).toEqual([]);
    app.unmount();
  });

  it("never shows an empty profile form when the own profile cannot be loaded", async () => {
    const { api } = makeSignedInWorld({ failMyProfile: true });
    const app = mount(
      React.createElement(SignedInApp, { api, session: sessionOf("A", ME), wsOrigin: ORIGINS.ws, onSignOut: jest.fn() }),
    );
    await flush(app);
    expect(app.text()).not.toContain("Save profile");
    expect(app.text()).not.toContain("About you");
    expect(app.text()).toContain("Try again");
    app.unmount();
  });
});

describe("double-tap guards and keeping words on failure", () => {
  it("sends only one profile save on a double tap, keeps words after a failure, and allows retrying", async () => {
    const hold = deferred<never>();
    const saveMyProfile = jest.fn(() => hold.promise);
    const app = mount(
      React.createElement(ProfileSetupScreen, {
        api: { saveMyProfile } as unknown as ApiClient,
        catalog: CATALOG,
        initial: { accountId: ME, handle: "me_here", ...CATALOG, bio: "Keep me" },
        onSaved: jest.fn(),
        onBack: jest.fn(),
      }),
    );
    await flush(app);
    const saveBtn = () => app.find('button "Save profile"', ({ props }) => props.label === "Save profile");
    (saveBtn().props.onPress as (() => void) | undefined)?.();
    (saveBtn().props.onPress as (() => void) | undefined)?.();
    expect(saveMyProfile).toHaveBeenCalledTimes(1);
    hold.reject(new Error("boom"));
    await flush(app);
    expect(app.drawn().some((one) => one.props.value === "Keep me")).toBe(true);
    saveMyProfile.mockResolvedValueOnce({ accountId: ME, handle: "me_here", ...CATALOG, bio: "Keep me" } as never);
    (saveBtn().props.onPress as (() => void) | undefined)?.();
    await flush(app);
    expect(saveMyProfile).toHaveBeenCalledTimes(2);
    app.unmount();
  });

  it("sends only one question request on a double tap and sends the chosen question promptId", async () => {
    const hold = deferred<never>();
    const sendFriendRequest = jest.fn(() => hold.promise);
    const app = mount(
      React.createElement(ProfileScreen, {
        api: { sendFriendRequest, getProfile: jest.fn(async () => ({ accountId: OTHER, handle: "quiet_owl", ...CATALOG })) } as unknown as ApiClient,
        profile: { accountId: OTHER, handle: "quiet_owl", ...CATALOG },
        own: CATALOG,
        onBack: jest.fn(),
      }),
    );
    await flush(app);
    await press(app, "Ask a question");
    await press(app, renderIntro({ introPromptId: "ask_tea" }));
    const sendBtn = () => app.find('button "Send this question"', ({ props }) => props.label === "Send this question");
    (sendBtn().props.onPress as (() => void) | undefined)?.();
    (sendBtn().props.onPress as (() => void) | undefined)?.();
    expect(sendFriendRequest).toHaveBeenCalledTimes(1);
    expect(sendFriendRequest).toHaveBeenCalledWith({ to: OTHER, introPromptId: "ask_tea" });
    hold.reject(new Error("boom"));
    await flush(app);
    app.unmount();
  });

  it("sends only one accept action on a double tap", async () => {
    const hold = deferred<never>();
    const actOnFriendRequest = jest.fn(() => hold.promise);
    const req = makeRequest({ id: "freq_AAAAAAAAAAAAAAAAAAAAAA", from: OTHER, introPromptId: "ask_tea" });
    const app = mount(
      React.createElement(RequestsScreen, {
        api: {
          listFriendRequests: async () => ({ items: [req] }),
          actOnFriendRequest,
        } as unknown as ApiClient,
        me: ME,
        bus: new EventBus(),
        onFriendsChanged: jest.fn(),
        scope: undefined,
      }),
    );
    await flush(app);
    const acceptBtn = () => app.find('button "Accept"', ({ props }) => props.label === "Accept");
    (acceptBtn().props.onPress as (() => void) | undefined)?.();
    (acceptBtn().props.onPress as (() => void) | undefined)?.();
    expect(actOnFriendRequest).toHaveBeenCalledTimes(1);
    hold.reject(new Error("boom"));
    await flush(app);
    app.unmount();
  });
});

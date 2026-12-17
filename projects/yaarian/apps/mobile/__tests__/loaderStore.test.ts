import type { ChatMessage, Friendship, ProfileCard, ServerEvent } from "@yaarian/shared";

import { ApiError } from "../src/api/errors";
import { EventBus } from "../src/events/bus";
import type { CallController } from "../src/hooks/useCalls";
import { useLoader } from "../src/hooks/useLoader";
import { CallOverlay } from "../src/screens/CallScreens";
import { ChatScreen } from "../src/screens/ChatScreen";
import { DiscoveryScreen } from "../src/screens/DiscoveryScreen";
import { RequestsScreen } from "../src/screens/RequestsScreen";
import { SettingsScreen } from "../src/screens/SettingsScreen";
import type { SessionStore } from "../src/session/sessionStore";
import { INITIAL_ACTIVE } from "../src/hooks/useCalls";
import { CALL_ID, FRIEND, FRIENDSHIP, ME, makeCall, makeMessage, makeRequest } from "../test-support/fixtures";
import { CATALOG, FRIEND_PROFILE, OWN_PROFILE, makeApi } from "../test-support/fakeApi";
import { act, mount, settle } from "../test-support/render";

// eslint-disable-next-line @typescript-eslint/no-require-imports -- a jest.mock factory must require lazily
jest.mock("react-native", () => require("../test-support/native").native);
// eslint-disable-next-line @typescript-eslint/no-require-imports -- a jest.mock factory must require lazily
jest.mock("livekit-client", () => require("../test-support/livekitFakes").liveKitClientModule);
// eslint-disable-next-line @typescript-eslint/no-require-imports -- a jest.mock factory must require lazily
jest.mock("@livekit/react-native", () => require("../test-support/livekitFakes").reactNativeModule);

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const friendship: Friendship = {
  id: FRIENDSHIP,
  friend: FRIEND,
  friendHandle: "chaiwala",
  since: "2026-12-10T00:00:00.000Z",
} as unknown as Friendship;

describe("request rows name the other person (M9)", () => {
  it("shows the handle from GET /v1/profiles/:id, never the raw account id", async () => {
    const api = makeApi({
      listFriendRequests: jest.fn(async () => ({ items: [makeRequest()] })),
      getProfile: jest.fn(async () => FRIEND_PROFILE),
    });
    const view = await mount(<RequestsScreen api={api} me={ME} bus={new EventBus()} onFriendsChanged={jest.fn()} />);
    await settle();
    expect(api.getProfile).toHaveBeenCalledWith(FRIEND);
    expect(view.text()).toContain("From chaiwala");
    expect(view.text()).not.toContain(FRIEND);
    await view.unmount();
  });

  it("falls back to a generic name when the profile cannot be read", async () => {
    const api = makeApi({
      listFriendRequests: jest.fn(async () => ({ items: [makeRequest({ from: ME, to: FRIEND })] })),
      getProfile: jest.fn(async () => {
        throw new ApiError("not_found", 404);
      }),
    });
    const view = await mount(<RequestsScreen api={api} me={ME} bus={new EventBus()} onFriendsChanged={jest.fn()} />);
    await settle();
    expect(view.text()).toContain("To Someone");
    await view.unmount();
  });
});

describe("chat (M8, M5)", () => {
  const props = (api: ReturnType<typeof makeApi>, bus: EventBus, callError: string | null = null) => ({
    api,
    me: ME,
    friendship,
    bus,
    onBack: jest.fn(),
    onCall: jest.fn(),
    onBlocked: jest.fn(),
    callError,
  });

  it("keeps a live message that arrives while the history request is still in flight", async () => {
    const history = deferred<{ items: ChatMessage[] }>();
    const api = makeApi({ listMessages: jest.fn(() => history.promise) });
    const bus = new EventBus();
    const view = await mount(<ChatScreen {...props(api, bus)} />);
    const live = makeMessage("live", "2026-12-16T12:05:00.000Z", FRIEND);
    await act(async () => bus.publish({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", type: "chat.message", message: live } as unknown as ServerEvent));
    expect(view.text()).toContain("hello live");
    await act(async () => history.resolve({ items: [makeMessage("old", "2026-12-16T12:00:00.000Z", FRIEND)] }));
    expect(view.text()).toContain("hello old");
    expect(view.text()).toContain("hello live");
    await view.unmount();
  });

  it("shows a call-start error inside the chat, where the user is", async () => {
    const view = await mount(<ChatScreen {...props(makeApi(), new EventBus(), "Calls aren't available with this friend yet.")} />);
    await settle();
    expect(view.text()).toContain("Calls aren't available with this friend yet.");
    await view.unmount();
  });
});

describe("call screens (m2, M9)", () => {
  function controller(phase: CallController["phase"]): CallController {
    return {
      phase,
      active: INITIAL_ACTIVE,
      error: null,
      start: jest.fn(),
      accept: jest.fn(),
      leave: jest.fn(),
      toggleMute: jest.fn(),
      toggleSpeaker: jest.fn(),
      dismiss: jest.fn(),
    };
  }

  it("offers Report and Block on the outgoing ringing screen, and blocking tears the call down", async () => {
    const api = makeApi({ block: jest.fn(async () => undefined) });
    const calls = controller({ kind: "outgoing", call: makeCall() });
    const view = await mount(<CallOverlay api={api} me={ME} calls={calls} handleOf={() => "chaiwala"} />);
    expect(view.text()).toContain("Calling chaiwala");
    expect(view.has("Report")).toBe(true);
    await view.click("Block");
    await settle();
    expect(api.block).toHaveBeenCalledWith({ accountId: FRIEND });
    expect(calls.leave).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it("does not tear the call down when the block request fails", async () => {
    const api = makeApi({
      block: jest.fn(async () => {
        throw new ApiError("network", 0);
      }),
    });
    const calls = controller({ kind: "outgoing", call: makeCall() });
    const view = await mount(<CallOverlay api={api} me={ME} calls={calls} handleOf={() => "chaiwala"} />);
    await view.click("Block");
    await settle();
    expect(calls.leave).not.toHaveBeenCalled();
    await view.unmount();
  });

  it("names the caller on an incoming call, with a generic fallback", async () => {
    const incoming = controller({ kind: "incoming", call: makeCall({ caller: FRIEND, callee: ME }) });
    const named = await mount(<CallOverlay api={makeApi()} me={ME} calls={incoming} handleOf={(id) => (id === FRIEND ? "chaiwala" : null)} />);
    expect(named.text()).toContain("chaiwala is calling");
    await named.unmount();
    const unknown = await mount(<CallOverlay api={makeApi()} me={ME} calls={incoming} handleOf={() => null} />);
    expect(unknown.text()).toContain("A friend is calling");
    expect(unknown.text()).not.toContain(CALL_ID);
    await unknown.unmount();
  });
});

describe("discovery (m1)", () => {
  const card = (handle: string): ProfileCard => ({ accountId: FRIEND, handle, interests: [], languages: ["en"] });

  it("ignores a response for old filters and clears the list when the filters change", async () => {
    const first = deferred<{ items: ProfileCard[]; nextCursor: string | null }>();
    const api = makeApi({ discover: jest.fn(() => first.promise) });
    const view = await mount(<DiscoveryScreen api={api} catalog={CATALOG} own={OWN_PROFILE} />);
    await view.click("en");
    await view.click("Browse");
    await view.click("ur"); // the filters change while the first request is still in flight
    await act(async () => first.resolve({ items: [card("stale_result")], nextCursor: "next" }));
    expect(view.text()).not.toContain("stale_result");
    expect(view.has("Show more")).toBe(false);
    await view.unmount();
  });

  it("resets pagination when the filters change after a page was shown", async () => {
    const api = makeApi({ discover: jest.fn(async () => ({ items: [card("page_one")], nextCursor: "next" })) });
    const view = await mount(<DiscoveryScreen api={api} catalog={CATALOG} own={OWN_PROFILE} />);
    await view.click("en");
    await view.click("Browse");
    await settle();
    expect(view.text()).toContain("page_one");
    expect(view.has("Show more")).toBe(true);
    await view.click("ur");
    expect(view.text()).not.toContain("page_one");
    expect(view.has("Show more")).toBe(false);
    await view.unmount();
  });
});

describe("settings (M10)", () => {
  const store = () => ({ saveQuietWindow: jest.fn(async () => undefined) }) as unknown as SessionStore & { saveQuietWindow: jest.Mock };

  it("remembers the quiet window only after the server confirmed it", async () => {
    const saved = { receiveCalls: true, quietHours: { startUtcMinute: 180, endUtcMinute: 720 } };
    const api = makeApi({ setCallSettings: jest.fn(async () => saved) });
    const sessionStore = store();
    const view = await mount(<SettingsScreen api={api} store={sessionStore} onSignOut={jest.fn()} />);
    await settle();
    await view.click("Save quiet hours");
    await settle();
    expect(api.setCallSettings).toHaveBeenCalledTimes(1);
    expect(sessionStore.saveQuietWindow).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it("does not remember it when the server refuses", async () => {
    const api = makeApi({
      setCallSettings: jest.fn(async () => {
        throw new ApiError("network", 0);
      }),
    });
    const sessionStore = store();
    const view = await mount(<SettingsScreen api={api} store={sessionStore} onSignOut={jest.fn()} />);
    await settle();
    await view.click("Save quiet hours");
    await settle();
    expect(sessionStore.saveQuietWindow).not.toHaveBeenCalled();
    await view.unmount();
  });
});

describe("useLoader (B1)", () => {
  function Probe({ load, onSet }: { load: () => Promise<string>; onSet: (set: (value: string) => void) => void }) {
    const loaded = useLoader(load);
    onSet(loaded.set);
    return <span>{`data=${loaded.data} error=${loaded.error} code=${loaded.errorCode}`}</span>;
  }

  it("set() clears a previous load error and its code", async () => {
    let set: ((value: string) => void) | null = null;
    const load = async (): Promise<string> => {
      throw new ApiError("not_found", 404);
    };
    const view = await mount(<Probe load={load} onSet={(s) => (set = s)} />);
    await settle();
    expect(view.text()).toContain("code=not_found");
    await act(async () => set!("saved"));
    expect(view.text()).toBe("data=saved error=null code=null");
    await view.unmount();
  });
});

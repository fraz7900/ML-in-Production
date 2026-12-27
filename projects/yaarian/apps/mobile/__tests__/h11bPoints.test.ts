/** T-051 H11b: the points of the review of H12b and H11 (F-T-051-41 to 43, 51 to 54, 61), and the notice at a start. */
import * as React from "react";
import { AppState, BackHandler } from "react-native";

import { AppRoot } from "../App";
import { callRuntimeFor } from "../src/calls/callScope";
import { LoaderStore } from "../src/hooks/loaderStore";
import { ApiError } from "../src/api/errors";
import { practiceRuntimeFor } from "../src/practice/practiceScope";
import { ChatScreen } from "../src/screens/ChatScreen";
import { FriendsScreen } from "../src/screens/FriendsScreen";
import { RegisterScreen, type RegisterScreenProps } from "../src/screens/RegisterScreen";
import { RequestsScreen } from "../src/screens/RequestsScreen";
import { UpdateCover, useFullScreenUp } from "../src/screens/UpdateCover";
import { appOwnerFor } from "../src/session/appOwner";
import { SessionStore } from "../src/session/sessionStore";
import { SignedInApp } from "../src/SignedInApp";
import { Button, CheckRow, Chip, Field, Notice } from "../src/ui/kit";
import { PracticeLayer } from "../src/ui/PracticeLayer";
import { PracticeReport } from "../src/ui/PracticeReport";
import { SafetyPanel } from "../src/ui/ReportPanel";
import { safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
import { HANDLE_TAKEN_TEXT } from "../src/viewmodel/accountTexts";
import { CODE_MISSING_TEXT, CODE_REFUSED_TEXT, CODE_UNREADABLE_TEXT, INVITATION_LABEL, INVITATION_TEXT } from "../src/viewmodel/invitationTexts";
import { useLoader } from "../src/hooks/useLoader";
import { UpdateNotice } from "../src/session/updateNotice";
import { CallLayer } from "../src/ui/CallLayer";
import { UPDATE_LINE, UPDATE_TEXT, UPDATE_TITLE } from "../src/viewmodel/updateTexts";
import { FRIEND, FRIENDSHIP, INSTALL_ID, ME, jsonResponse, makeRequest } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

/** What the screens hand to `useSpoken`, and what is subscribed to through `useSyncExternalStore`. */
const mockSaid: (string | null)[] = [];
const mockSubscribers: ((listener: () => void) => unknown)[] = [];
jest.mock("react", () => {
  const shimmed = (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(
    jest.requireActual("react") as typeof import("react"),
  );
  return {
    ...shimmed,
    useSyncExternalStore: (subscribe: (listener: () => void) => unknown, get: () => unknown) => (mockSubscribers.push(subscribe), get()),
  };
});
jest.mock("../src/ui/useSpoken", () => ({ useSpoken: (text: string | null) => void mockSaid.push(text) }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("../src/calls/rollout", () => ({ ...(jest.requireActual("../src/calls/rollout") as object), PRACTICE_SCREENS_ENABLED: true }));
jest.mock("../src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const KEY = "yaarian.session";
const CODE = "ABCDEFGHJKMNPQRS"; // pragma: allowlist secret

interface Props {
  children?: unknown;
  label?: string;
  text?: string | null;
  live?: boolean;
  value?: unknown;
  silenced?: boolean;
  covered?: () => boolean;
  onPress?: () => void;
  onNotNow?: () => void;
  onChangeText?: (text: string) => void;
  onChange?: (on: boolean) => void;
  [name: string]: unknown;
}
type Element = React.ReactElement<Props>;
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const element = node as Element;
  return [element, ...elements(element.props.children)];
}
const of = (tree: unknown, type: unknown) => elements(tree).filter((element) => element.type === type);
const texts = (tree: unknown) => of(tree, Notice).map(({ props }) => props.text);

const fronts: (() => void)[] = [];
beforeEach(() => {
  mockSaid.length = 0;
  mockSubscribers.length = 0;
  fronts.length = 0;
  jest.spyOn(AppState, "addEventListener").mockImplementation(((_: string, handler: (state: string) => void) => {
    fronts.push(() => handler("active"));
    return { remove: () => undefined };
  }) as never);
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((() => ({ remove: () => undefined })) as never);
});
afterEach(() => jest.restoreAllMocks());

/** The registration screen; `answer` resolves its registrations. */
function registration(initial: Partial<RegisterScreenProps> = {}) {
  const sent: (string | undefined)[] = [];
  const box: RegisterScreenProps = {
    busy: false,
    error: null,
    invited: true,
    onSubmit: async (_form, _close, invitation) => (sent.push(invitation), null),
    ...initial,
  };
  const mount = mountShimmed((given: RegisterScreenProps) => RegisterScreen({ ...given }), box);
  const tree = () => elements(mount.render());
  const field = (label: string) => tree().find(({ type, props }) => type === Field && props.label === label)?.props;
  const fill = () => {
    field("Choose a handle")!.onChangeText!("chai_lover");
    for (const index of [0, 1]) tree().filter(({ type }) => type === CheckRow)[index]!.props.onChange!(true);
  };
  const type = (code: string) => field(INVITATION_LABEL)!.onChangeText!(code);
  const proceed = async () => {
    tree().find(({ type: kind, props }) => kind === Button && props.label === "Continue")!.props.onPress!();
    await flush();
  };
  /** The one line that says errors: the last one. */
  const errorLine = () => tree().filter(({ type }) => type === Notice).at(-1)!.props;
  const spoken = () => (mockSaid.length = 0, tree(), mockSaid.filter((text) => text !== null));
  return { box, sent, field, fill, type, proceed, errorLine, spoken };
}

describe("52: 'This code doesn't work' belongs to the code that was refused", () => {
  async function refused() {
    const t = registration();
    t.fill();
    t.type(CODE);
    await t.proceed();
    t.box.error = CODE_REFUSED_TEXT;
    expect(t.errorLine().text).toBe(CODE_REFUSED_TEXT);
    return t;
  }

  it("goes when the field changes, and does not come back with the same text", async () => {
    const t = await refused();
    t.type(`${CODE}X`);
    expect(t.errorLine().text).toBeNull();
    t.type(CODE);
    expect(t.errorLine().text).toBeNull();
    await t.proceed();
    expect(t.errorLine().text).toBe(CODE_REFUSED_TEXT);
  });

  it("is not said of a code that was not tried", async () => {
    const t = await refused();
    t.type("7K3M");
    await t.proceed();
    expect(t.errorLine().text).toBe(CODE_UNREADABLE_TEXT);
    t.type("7K3M-Q");
    expect(t.errorLine().text).toBeNull();
    expect(t.spoken()).toEqual([INVITATION_TEXT]);
  });

  it("is not shown for a code that was typed while the old one was out", async () => {
    const t = registration();
    t.fill();
    t.type(CODE);
    const change = t.field(INVITATION_LABEL)!.onChangeText!;
    await t.proceed();
    change("AAAA-BBBB-CCCC-DDDD");
    t.box.error = CODE_REFUSED_TEXT;
    expect(t.errorLine().text).toBeNull();
  });
});

describe("51: the errors are said", () => {
  it.each([HANDLE_TAKEN_TEXT, CODE_REFUSED_TEXT])("comes into a live line that was there (Android): %s", async (text) => {
    const t = registration();
    t.fill();
    t.type(CODE);
    await t.proceed();
    expect(t.errorLine()).toMatchObject({ live: true, text: null });
    t.box.error = text;
    expect(t.errorLine()).toMatchObject({ live: true, text });
  });

  it("is said once on iOS, the other errors of the registration too", () => {
    const t = registration({ error: HANDLE_TAKEN_TEXT, invited: false });
    expect(t.spoken()).toEqual([HANDLE_TAKEN_TEXT]);
  });
});

describe("53: an empty field is no wrong code", () => {
  it.each(["", "  "])("'%s' goes without a code", async (typed) => {
    const t = registration();
    t.fill();
    t.type(typed);
    await t.proceed();
    expect(t.sent).toEqual([undefined]);
    expect(t.errorLine().text).toBeNull();
  });
});

describe("54: what the invitation's tests did not hold", () => {
  async function app(reply: () => Response | Promise<Response>) {
    const storage = memoryStorage({ "yaarian.installId": INSTALL_ID });
    const store = new SessionStore(storage, () => INSTALL_ID);
    const fetchImpl = (async () => reply()) as unknown as typeof fetch;
    const { auth } = appOwnerFor(store, { origins: ORIGINS, fetchImpl });
    auth.load().catch(() => undefined);
    await flush();
    const submit = () => auth.register({ handle: "chai_lover", declaredAdult: true, acceptedTerms: true }, undefined, CODE);
    return { auth, submit };
  }

  it("a refused code is nowhere in the app's state", async () => {
    const t = await app(() => jsonResponse({ error: "invitation_required" }, 403));
    await t.submit();
    expect(t.auth.getView().invited).toBe(true);
    expect(JSON.stringify(t.auth.getView())).not.toContain(CODE);
  });

  it("no field after an error that is not that refusal", async () => {
    const t = await app(() => Promise.reject(new Error("offline")));
    await t.submit();
    expect(t.auth.getView().invited).toBe(false);
    expect(registration({ invited: false, error: "Can't reach Yaarian." }).field(INVITATION_LABEL)).toBeUndefined();
  });

  it("the invitation's words come into a live line that was there", () => {
    const t = registration({ invited: false });
    const live = (invited: boolean) =>
      of(mountShimmed(RegisterScreen, { ...t.box, invited }).render(), Notice).filter(({ props }) => props.live === true);
    expect(live(true).map(({ props }) => props.text)).toContain(INVITATION_TEXT);
    expect(live(false)).toHaveLength(live(true).length);
  });
});

/** The running app with a stored sign-in; `open` says which requests the server still answers. */
async function phone(server: { old: boolean }) {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(sessionOf("A", ME)) });
  const store = new SessionStore(storage, () => INSTALL_ID);
  const request = makeRequest({ from: FRIEND, to: ME } as never);
  const sent: string[] = [];
  /** The contract: what an app that is too old may still do (`access.ts`, H10-0b). */
  const open = [
    /^POST \/v1\/(blocks|reports)$/,
    /^POST \/v1\/(friend-requests|talk-requests|calls)\/[^/]+\/actions$/,
    /^DELETE \/v1\/session$/,
    /^POST \/v1\/session\/renew$/,
    /^PUT \/v1\/me\/(call-settings|practice)$/,
    /^GET \/v1\/(account\/status|me\/profile|me\/call-settings|me\/practice|friendships|friend-requests|talk-requests)$/,
    /^GET \/v1\/(profiles\/[^/]+|friendships\/[^/]+\/messages)$/,
  ];
  const answers: Record<string, () => Response> = {
    "GET /v1/me/profile": () => jsonResponse({ accountId: ME, handle: "me_here", interests: ["music"], languages: ["en"] }),
    "GET /v1/catalog": () => jsonResponse({ interests: ["music"], languages: ["en"], introPrompts: [] }),
    "GET /v1/friendships": () =>
      jsonResponse({ items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" }] }),
    "GET /v1/friend-requests": () => jsonResponse({ items: [request] }),
    [`GET /v1/friendships/${FRIENDSHIP}/messages`]: () => jsonResponse({ items: [] }),
    [`POST /v1/friend-requests/${request.id}/actions`]: () => jsonResponse({ ...request, status: "declined" }),
    "POST /v1/blocks": () => new Response(null, { status: 204 }),
    "POST /v1/reports": () => new Response(null, { status: 204 }),
  };
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const line = `${init.method} ${url.slice(ORIGINS.http.length)}`;
    sent.push(line);
    if (server.old && !open.some((one) => one.test(line))) return jsonResponse({ error: "client_too_old" }, 403);
    return answers[line]?.() ?? jsonResponse({ error: "not_found" }, 404);
  }) as unknown as typeof fetch;
  const owner = appOwnerFor(store, { origins: ORIGINS, fetchImpl });
  const root = mountShimmed(AppRoot, { origins: ORIGINS, store, fetchImpl, environment: "test" });
  root.render();
  await flush();
  const app = () => root.render() as unknown as React.ReactElement<Record<string, unknown>>;

  // Each screen of these gets a mount of its own, kept while it is shown, so that its loads and state are real.
  const screens: unknown[] = [SignedInApp, FriendsScreen, ChatScreen, RequestsScreen, SafetyPanel];
  const mounts = new Map<unknown, { box: { props: object }; render: () => unknown }>();
  const draw = (node: unknown): Element[] => {
    if (Array.isArray(node)) return node.flatMap(draw);
    if (!React.isValidElement(node)) return [];
    const element = node as Element;
    if (!screens.includes(element.type)) return [element, ...draw(element.props.children)];
    let mount = mounts.get(element.type);
    if (mount === undefined) {
      const box = { props: element.props as object };
      const component = element.type as (props: object) => unknown;
      mount = { box, render: mountShimmed((given: typeof box) => component(given.props), box).render };
      mounts.set(element.type, mount);
    }
    mount.box.props = element.props;
    return [element, ...draw(mount.render())];
  };
  const tree = async () => {
    draw(app());
    await flush();
    return draw(app());
  };
  const find = async (type: unknown, label: string) => (await tree()).find((found) => (found.type === type || (type === Button && typeof found.props.selected === "boolean")) && found.props.label === label);
  const press = async (label: string, type: unknown = Button) => {
    (await find(type, label))!.props.onPress!();
    await flush();
  };
  const comeBack = async () => {
    fronts.forEach((handler) => handler());
    await flush();
  };
  const count = (line: string) => sent.filter((found) => found === line).length;
  return { ...owner, request, sent, app, tree, find, press, comeBack, count };
}

describe("61, seen from the app: an app that is started anew while too old", () => {
  it("gets past the waiting screen after 'Not now', and reports, blocks and declines through the screens", async () => {
    const running = await phone({ old: true });
    let tree = await running.tree();
    of(tree, UpdateCover)[0]!.props.onNotNow!();
    tree = await running.tree();
    expect(of(tree, UpdateCover)).toHaveLength(0);

    await running.press("Requests");
    await running.press("Decline");
    expect(running.count(`POST /v1/friend-requests/${running.request.id}/actions`)).toBe(1);

    await running.press("Friends");
    const friends = of(await running.tree(), FriendsScreen)[0]!.props as unknown as React.ComponentProps<typeof FriendsScreen>;
    friends.onOpen(friends.friends.data!.items[0]!);
    let clock = 0;
    const clockSpy = jest.spyOn(performance, "now").mockImplementation(() => clock);
    try {
      await running.press("Report");
      await running.press("Harassment", Chip);
      clock += 600;
      await running.press("Send report");
      expect(running.count("POST /v1/reports")).toBe(1);
      await running.press("Block");
      clock += 600;
      await running.press("Block");
      expect(running.count("POST /v1/blocks")).toBe(1);
      expect(running.auth.getView().state.kind).toBe("signedIn");
    } finally {
      clockSpy.mockRestore();
    }
  });
});

describe("41: when the server no longer refuses, what had failed is loaded again", () => {
  it("once, and nothing else", async () => {
    const server = { old: true };
    const running = await phone(server);
    of(await running.tree(), UpdateCover)[0]!.props.onNotNow!();
    await running.tree();
    // The friends are not counted: they are read at every return anyway (F-T-052-252).
    const counts = () => ["GET /v1/catalog", "GET /v1/me/profile"].map(running.count);
    const before = counts();
    // Still refused: only the question of the notice goes out.
    await running.comeBack();
    await running.tree();
    expect(counts()).toEqual([before[0]! + 1, before[1]]);
    server.old = false;
    await running.comeBack();
    await running.tree();
    // The catalog twice more: the question, and the load that had been refused.
    expect(counts()).toEqual([before[0]! + 3, before[1]]);
    await running.comeBack();
    await running.tree();
    expect(counts()).toEqual([before[0]! + 3, before[1]]);
    expect(texts(await running.tree())).not.toContain(UPDATE_LINE);
  });

  it("only a load that was refused for that is asked again", async () => {
    const failures = [new ApiError("client_too_old", 403), new ApiError("network", 0)];
    const loads = failures.map((failure) => jest.fn(async () => Promise.reject(failure)));
    const stores = loads.map((load) => new LoaderStore(load));
    stores.forEach((store) => store.reload());
    await flush();
    stores.forEach((store) => store.reloadRefused());
    expect(loads.map((load) => load.mock.calls.length)).toEqual([2, 1]);
  });
});

describe("43: the panel of a practice card", () => {
  it("knows that something covers it, also when that came after it was drawn", async () => {
    const running = await phone({ old: false });
    await running.tree();
    const scope = running.scopes.current()!;
    const calls = callRuntimeFor(scope, { selfId: ME, environment: "test" })!;
    const practice = practiceRuntimeFor(scope, { selfId: ME, calls })!;
    const reporting = {
      api: scope.api,
      outbox: safetyOutboxFor(scope)!,
      blockPeer: async () => "ok" as const,
      open: { requestId: "treq_AAAAAAAAAAAAAAAAAAAAAA", accountId: FRIEND as never, name: null },
      set: () => undefined,
    };
    const box = { silenced: false };
    const mount = mountShimmed((given: typeof box) => PracticeLayer({ practice, calls: null, reporting, silenced: given.silenced }), box);
    const covered = of(mount.render(), PracticeReport)[0]!.props.covered!;
    expect(covered()).toBe(false);
    box.silenced = true;
    mount.render();
    expect(covered()).toBe(true);
  });
});

describe("the notice at a start", () => {
  it("keeps one key while the profile loads beneath it, so that it is not built anew and said twice", async () => {
    const running = await phone({ old: true });
    await running.tree();
    const box = running.app().props;
    const signed = mountShimmed((props: object) => SignedInApp(props as never), box);
    const top = () => {
      const root = signed.render() as Element;
      const layer = (root.props.children as unknown[]).filter((child) => React.isValidElement(child)).at(-1) as Element;
      return [layer.key, (layer.props.children as Element).type];
    };
    expect(top()).toEqual(["question", UpdateCover]);
    await flush();
    expect(top()).toEqual(["question", UpdateCover]);
  });
});

describe("42: what the notice's tests did not hold", () => {
  it("the cover's words come into a live line that was there (Android)", () => {
    const mount = mountShimmed(UpdateCover, { onNotNow: () => undefined });
    expect(of(mount.render(), Notice)[0]!.props).toMatchObject({ live: true, text: null });
    expect(of(mount.render(), Notice)[0]!.props).toMatchObject({ live: true, text: UPDATE_TEXT });
  });

  it("the registration's two lines are live", () => {
    const lines = of(mountShimmed(RegisterScreen, registration({ tooOld: true }).box).render(), Notice);
    const notice = lines.filter(({ props }) => props.text === UPDATE_TITLE || props.text === UPDATE_TEXT);
    expect(notice.map(({ props }) => props.live)).toEqual([true, true]);
  });

  it("the line is in an open chat too", async () => {
    const running = await phone({ old: true });
    of(await running.tree(), UpdateCover)[0]!.props.onNotNow!();
    const friends = of(await running.tree(), FriendsScreen)[0]!.props as unknown as React.ComponentProps<typeof FriendsScreen>;
    friends.onOpen(friends.friends.data!.items[0]!);
    const tree = await running.tree();
    expect(of(tree, ChatScreen)).not.toHaveLength(0);
    expect(texts(tree)).toContain(UPDATE_LINE);
  });

  it("the card's layer under the cover is silenced", async () => {
    const running = await phone({ old: true });
    expect(of(await running.tree(), PracticeLayer)[0]!.props.silenced).toBe(true);
  });

  it("the wait for a call or a practice screen listens to all three", () => {
    const heard = { calls: 0, asker: 0, answer: 0 };
    const source = (name: keyof typeof heard) => () => ((heard[name] += 1), () => undefined);
    const calls = { subscribe: source("calls"), snapshot: () => ({ phase: "idle", overlay: false }) };
    const practice = {
      subscribe: source("asker"),
      snapshot: () => ({ phase: "none" }),
      answer: { subscribe: source("answer"), snapshot: () => ({ connecting: false }) },
    };
    mockSubscribers.length = 0;
    mountShimmed(() => useFullScreenUp(calls as never, practice as never), {}).render();
    mockSubscribers.forEach((subscribe) => subscribe(() => undefined));
    expect(heard).toEqual({ calls: 1, asker: 1, answer: 1 });
  });
});

describe("S2b: the open points of the last review", () => {
  it("101: an empty field, asked again, says so", async () => {
    const storage = memoryStorage({ "yaarian.installId": INSTALL_ID });
    const fetchImpl = (async () => jsonResponse({ error: "invitation_required" }, 403)) as unknown as typeof fetch;
    const { auth } = appOwnerFor(new SessionStore(storage, () => INSTALL_ID), { origins: ORIGINS, fetchImpl });
    auth.load().catch(() => undefined);
    await flush();
    const submit = () => auth.register({ handle: "chai_lover", declaredAdult: true, acceptedTerms: true });
    await submit();
    expect([auth.getView().invited, auth.getView().error]).toEqual([true, null]); // the first time the field appears
    await submit();
    expect(auth.getView().error).toBe(CODE_MISSING_TEXT);
  });

  it("101: those words go when the field is typed in", async () => {
    const t = registration();
    t.fill();
    await t.proceed();
    t.box.error = CODE_MISSING_TEXT;
    expect(t.errorLine().text).toBe(CODE_MISSING_TEXT);
    t.type("7");
    expect(t.errorLine().text).toBeNull();
  });

  it("102: an old error does not come back while typing after an unreadable code", async () => {
    const t = registration();
    t.fill();
    t.box.error = HANDLE_TAKEN_TEXT;
    t.type("7K3M");
    await t.proceed();
    expect(t.errorLine().text).toBe(CODE_UNREADABLE_TEXT);
    t.type("7K3M-Q");
    expect(t.errorLine().text).toBeNull();
    t.type(CODE);
    await t.proceed();
    expect(t.errorLine().text).toBe(HANDLE_TAKEN_TEXT); // the new request's own answer
  });

  it("103: 'Please update' is said once, other errors still show", () => {
    const t = registration({ tooOld: true, error: UPDATE_LINE });
    t.errorLine();
    expect(t.errorLine().text).toBeNull();
    expect(t.spoken()).not.toContain(UPDATE_LINE);
    t.box.error = HANDLE_TAKEN_TEXT;
    expect(t.errorLine().text).toBe(HANDLE_TAKEN_TEXT);
  });

  it("104: a reason that is there at the start comes into a live line that was there", () => {
    const t = registration({ error: HANDLE_TAKEN_TEXT });
    expect(t.errorLine()).toMatchObject({ live: true, text: null });
    expect(t.errorLine()).toMatchObject({ live: true, text: HANDLE_TAKEN_TEXT });
  });

  /** The app's notice, from refused to gone. */
  async function noticeGoes(notice: UpdateNotice) {
    notice.refused();
    notice.front();
    await flush();
  }

  it("105: a screen that was left loads nothing when the notice goes", async () => {
    const load = jest.fn(async () => Promise.reject(new ApiError("client_too_old", 403)));
    const followed = new UpdateNotice(async () => undefined);
    const screen = mountShimmed(() => useLoader(load, { follows: followed }), {});
    screen.render();
    await flush();
    screen.unmount();
    await noticeGoes(followed);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("105: a listener that stopped is not told, and 'Not now' tells nobody", async () => {
    const [stays, left] = [jest.fn(), jest.fn()];
    const notice = new UpdateNotice(async () => undefined);
    const stop = notice.onGone(stays);
    notice.onGone(left)();
    notice.refused();
    notice.notNow();
    expect(stays).not.toHaveBeenCalled();
    await noticeGoes(notice);
    expect([stays.mock.calls.length, left.mock.calls.length]).toEqual([1, 0]);
    stop();
  });

  it("412: the box of a failed block is out of reach under the 'please update' cover", async () => {
    const running = await phone({ old: true });
    // The box goes to the call layer, which draws it where the call's screen leaves room.
    const covered = async () => (of(await running.tree(), CallLayer)[0]!.props.notices as React.ReactElement<Props>).props.covered;
    expect(await covered()).toBe(true);
    of(await running.tree(), UpdateCover)[0]!.props.onNotNow!();
    expect(await covered()).toBe(false);
  });
});

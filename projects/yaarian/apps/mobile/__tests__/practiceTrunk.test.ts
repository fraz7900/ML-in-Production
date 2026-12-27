// T-041 S7, the joined trunk: what no slice could test on its own.
import { AppState, BackHandler } from "react-native";

import { EventBus } from "../src/events/bus";
import * as practiceScope from "../src/practice/practiceScope";
import type { PracticeSession } from "../src/practice/meeting";
import { SettingsHome } from "../src/screens/NotYet";
import { SignedInApp } from "../src/SignedInApp";
import { SessionScope } from "../src/sync/sessionScope";
import { PracticeLayer } from "../src/ui/PracticeLayer";
import { req } from "../test-support/askHarness";
import { askWorld, CHOICE, flush, pass } from "../test-support/askWorld";
import { ME } from "../test-support/callFakes";
import { FRIEND } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";
import { sessionOf } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("../src/calls/rollout", () =>
  Object.defineProperty({ ...jest.requireActual<object>("../src/calls/rollout") }, "PRACTICE_SCREENS_ENABLED", { get: () => true }),
);
jest.mock("expo-crypto", () => ({ randomUUID: () => "11111111-1111-4111-8111-111111111111" }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("../src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));
jest.mock("../src/hooks/useLoader", () => ({
  useLoader: () => ({ data: { items: [], handle: "me", interests: [], languages: [] }, loading: false, error: null, errorCode: null, reload: jest.fn(), set: jest.fn() }),
  messageFor: () => "failed",
}));

interface Node {
  type: unknown;
  props: Record<string, unknown>;
}
function elements(node: unknown): Node[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (node === null || typeof node !== "object" || !("props" in node)) return [];
  const element = node as Node;
  return [element, ...elements(element.props.children)];
}

afterEach(() => jest.restoreAllMocks());

it("SignedInApp gives Settings the session's own practice state", () => {
  const own = { get: () => null };
  jest.spyOn(practiceScope, "practiceRuntimeFor").mockReturnValue({ own, foreground: jest.fn() } as unknown as PracticeSession);
  jest.spyOn(AppState, "addEventListener").mockReturnValue({ remove: jest.fn() } as never);
  const api = { forSession: () => api };
  const scope = new SessionScope({ api: api as never, bus: new EventBus() });
  const app = mountShimmed(SignedInApp, { api, session: { ...sessionOf("A"), accountId: ME }, wsOrigin: "wss://x.example.test", onSignOut: jest.fn(), scope, environment: "test" } as never);
  const settings = elements(app.render()).find(({ props }) => props.label === "Settings")!;
  (settings.props.onPress as () => void)();
  expect(elements(app.render()).find(({ type }) => type === SettingsHome)!.props.practiceOwn).toBe(own);
});

it("Back with the report panel over an asker's ending closes the panel only", () => {
  const handlers: (() => unknown)[] = [];
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((_name, handler) => {
    handlers.push(handler as () => unknown);
    return { remove: () => undefined } as never;
  });
  const snapshot = { phase: "noCall", to: FRIEND, name: "sam", refusal: null, offline: false, canRetry: false };
  const practice = { snapshot: () => snapshot, subscribe: () => () => undefined, dismiss: jest.fn(), cancel: jest.fn(),
    answer: { snapshot: () => ({ connecting: false }), subscribe: () => () => undefined, cancel: jest.fn() } };
  const reporting = { open: { requestId: "r", accountId: FRIEND, name: "sam" }, set: jest.fn() };
  mountShimmed(PracticeLayer, { practice, calls: null, reporting } as never).render();
  handlers[0]!();
  expect([reporting.set.mock.calls, practice.dismiss.mock.calls.length, practice.cancel.mock.calls.length]).toEqual([[[null]], 0, 0]);
});

describe("the two sides, put together", () => {
  const OTHER = "acct_EEEEEEEEEEEEEEEEEEEEEE";
  const theirs = (from: string) => req({ id: `treq_${"U".repeat(22)}`, requester: from as never, recipient: ME as never });

  const THEIR_CALL = {
    call: { id: `call_${"Z".repeat(22)}`, kind: "practice", requestId: theirs(OTHER).id, caller: OTHER, callee: ME, language: "ur",
      state: "accepted", createdAt: "2026-12-16T12:00:00.000Z", endsAt: "2026-12-16T12:30:00.000Z" },
    acceptedByThisSession: true,
  };
  let t: ReturnType<typeof askWorld>;
  afterEach(async () => {
    t.scope.close();
    await t.settleAll();
  });
  const carded = async (from: string) => {
    t.bus.publish({ v: 1, eventId: "e", type: "talk.request.received", request: theirs(from) } as never);
    await flush();
    expect(t.runtime.answer.snapshot().card?.id).toBe(theirs(from).id);
  };

  it("has the doors the screens use", () => {
    t = askWorld();
    const { microphone, dismiss, answer, own } = t.runtime;
    expect([microphone, dismiss, answer.microphone, answer.dismiss, own.requestsOn, own.setRequests].map((door) => typeof door))
      .toEqual(Array(6).fill("function"));
  });

  it("2417: asking a person whose request I put away draws their card again", async () => {
    t = askWorld({ conflict: true });
    await carded(FRIEND);
    t.runtime.answer.notNow(theirs(FRIEND).id);
    expect(t.runtime.answer.snapshot().card).toBeNull();
    t.runtime.ask(CHOICE);
    await flush();
    t.of("GET /v1/talk-requests").at(-1)!.resolve({ items: [theirs(FRIEND)] });
    await flush();
    expect([t.runtime.answer.snapshot().card?.id, t.runtime.snapshot().phase]).toEqual([theirs(FRIEND).id, "none"]);
  });

  it("my request accepted while their call is connecting waits 10 s, then is ended; theirs goes on", async () => {
    t = askWorld();
    await t.ask();
    await carded(OTHER);
    t.runtime.answer.yes(theirs(OTHER).id);
    await flush();
    t.of(`POST /v1/talk-requests/${theirs(OTHER).id}/actions`)[0]!.resolve(THEIR_CALL);
    await flush();
    await t.accept(1);
    await pass(t.clock, 9_000);
    expect([t.gets(1).length, t.ends(1).length]).toEqual([0, 0]);
    await pass(t.clock, 1_100);
    expect([t.gets(1).length, t.ends(1).length, t.runtime.answer.snapshot().connecting]).toEqual([0, 1, true]);
  });
});

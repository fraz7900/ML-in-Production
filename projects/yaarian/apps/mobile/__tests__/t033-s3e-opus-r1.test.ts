/**
 * T-033 S3e, second review at 70003b7f. Each test states what the person should get; at 70003b7f the ones marked RED fail.
 * To take over: copy into apps/mobile/__tests__/.
 */
import type { AccountId } from "@yaarian/shared";
import * as React from "react";

import { ApiError } from "../src/api/errors";
import { callRuntimeFor } from "../src/calls/callScope";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { CallLayer } from "../src/ui/CallLayer";
import { makeGuardClock } from "../test-support/safetyHelpers";
import { SafetyPanel } from "../src/ui/ReportPanel";
import { SafetyNotices } from "../src/ui/SafetyNotices";
import { safetyOutboxFor, unsentText } from "../src/viewmodel/safetyOutbox";
import { FakeClock, incoming, ringing } from "../test-support/callFakes";
import { FRIEND, ME } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { deferred } from "../test-support/storageFakes";

const mockCleanups: (() => void)[] = [];
jest.mock("react", () => {
  const hooks = (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(
    jest.requireActual("react"),
  ) as unknown as typeof import("react");
  return {
    ...hooks,
    useEffect: (effect: () => unknown) =>
      hooks.useEffect(() => {
        const cleanup = effect();
        if (typeof cleanup === "function") mockCleanups.push(cleanup as () => void);
      }),
  };
});
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

afterEach(() => {
  mockCleanups.length = 0;
});

const SAM = FRIEND as AccountId;
const KIM = "acct_KKKKKKKKKKKKKKKKKKKKKK" as AccountId;
const block = (accountId: AccountId) => ({ kind: "block", accountId }) as const;
const report = (accountId: AccountId) => ({ kind: "report", report: { targetAccountId: accountId, context: "profile", category: "harassment" } }) as const;

function world() {
  const sent: { kind: string; input: unknown; reply: ReturnType<typeof deferred<void>> }[] = [];
  const request = (kind: string) =>
    jest.fn((input: unknown) => {
      const reply = deferred<void>();
      sent.push({ kind, input, reply });
      return reply.promise;
    });
  const api = { block: request("block"), report: request("report") };
  const scope = new SessionScope({ api: api as never, bus: new EventBus() });
  const outbox = safetyOutboxFor(scope)!;
  const fail = async (index: number, error = new ApiError("network", 0)) => {
    sent[index]!.reply.reject(error);
    await flush();
  };
  const succeed = async (index: number) => {
    sent[index]!.reply.resolve();
    await flush();
  };
  return { api, scope, outbox, sent, fail, succeed };
}

type Found = React.ReactElement<Record<string, unknown>>;
function find(node: unknown, match: (element: Found) => boolean): Found[] {
  if (Array.isArray(node)) return node.flatMap((child) => find(child, match));
  if (!React.isValidElement(node)) return [];
  const element = node as Found;
  return [...(match(element) ? [element] : []), ...Object.values(element.props).flatMap((value) => find(value, match))];
}
const press = (tree: unknown, label: string) => (find(tree, (e) => e.props.label === label)[0]!.props.onPress as () => void)();
const notice = (tree: unknown): unknown => find(tree, (e) => "text" in e.props).map((e) => e.props.text).at(-1);

function panel(w: ReturnType<typeof world>, onBlocked = jest.fn()) {
  const clock = makeGuardClock();
  const mounted = mountShimmed(SafetyPanel, { api: w.api as never, target: { accountId: SAM, context: "profile" }, name: "Sam", outbox: w.outbox, onBlocked, now: clock.now });
  const before = mockCleanups.length;
  mounted.render();
  const own = mockCleanups.splice(before);
  const sendReport = () => {
    press(mounted.render(), "Report");
    mounted.render();
    clock.pass();
    press(mounted.render(), "Harassment");
    press(mounted.render(), "Send report");
  };
  const block = () => {
    press(mounted.render(), "Block");
    mounted.render();
    clock.pass();
    press(mounted.render(), "Block");
  };
  return { render: () => mounted.render(), sendReport, block, leave: () => own.forEach((c) => c()), onBlocked };
}

function call() {
  const w = world();
  const clock = new FakeClock();
  const options = { selfId: ME, environment: "test" as const, now: clock.now, setTimer: clock.setTimer };
  const runtime = callRuntimeFor(w.scope, options)!;
  const mount = () => mountShimmed(CallLayer, { scope: w.scope, api: w.api as never, friends: [{ friend: FRIEND, friendHandle: "Sam" }] as never, notices: "the box", ...options });
  w.scope.bus.publish(ringing(incoming(clock)));
  const pressBlock = (layer: ReturnType<typeof mount>) => {
    const { safety } = (layer.render() as Found).props as { safety: React.ReactElement<{ blockPeer: (id: string) => Promise<string> }> };
    return safety.props.blockPeer(FRIEND);
  };
  const note = (layer: ReturnType<typeof mount>) => ((layer.render() as Found).props.model as { note: string | null }).note;
  return { ...w, runtime, mount, pressBlock, note };
}

const CLAIMS_NOT_BLOCKED = /couldn.t block/i;
/** The words of 581 and 587, which the call's screen now shows. */
const SAYS_IT = /don't know if this person is blocked/i;

describe("581 a block that worked, whose answer was lost", () => {
  test("RED the box does not say outright that the block failed when nobody knows", async () => {
    const w = world();
    const screen = panel(w);
    screen.block();
    screen.leave();
    await w.fail(0); // the connection broke after the server had stored the block
    expect(unsentText(w.outbox.getSnapshot()[0]!)).not.toMatch(CLAIMS_NOT_BLOCKED);
  });

  test("RED the server's own word, block.applied, takes the block out of the box", async () => {
    const w = world();
    const screen = panel(w);
    screen.block();
    screen.leave();
    await w.fail(0);
    w.scope.bus.publish({ v: 1, eventId: "evt_AAAAAAAAAAAAAAAAAAAAAA", at: "2026-12-23T12:00:00.000Z", type: "block.applied", accountId: SAM } as never);
    await flush();
    expect(w.outbox.getSnapshot()).toEqual([]);
  });

  test("RED block.applied that comes BEFORE the lost answer keeps the box empty", async () => {
    const w = world();
    const screen = panel(w);
    screen.block();
    screen.leave();
    w.scope.bus.publish({ v: 1, eventId: "evt_AAAAAAAAAAAAAAAAAAAAAA", at: "2026-12-23T12:00:00.000Z", type: "block.applied", accountId: SAM } as never);
    await w.fail(0, new ApiError("internal", 503)); // stored, then the clean-up of the room failed: safety/routes.ts
    expect(w.outbox.getSnapshot()).toEqual([]);
  });
});

describe("582 a block on a call, and the screen is taken down and built again (S3c)", () => {
  test("RED it fails after the rebuild: the new screen or the box says so", async () => {
    const t = call();
    const first = t.mount();
    const result = t.pressBlock(first);
    mockCleanups.splice(0).forEach((cleanup) => cleanup()); // the old screen goes away
    const second = t.mount();
    expect(t.note(second)).toBeNull();
    await t.fail(0);
    await result;
    expect([t.note(second), t.outbox.getSnapshot().length]).not.toEqual([null, 0]);
  });

  test("control: without a rebuild the call's screen says so", async () => {
    const t = call();
    const first = t.mount();
    const result = t.pressBlock(first);
    await t.fail(0);
    await result;
    expect(t.note(first)).toMatch(SAYS_IT);
  });
});

describe("583 the same report a second time in one session", () => {
  test("RED the first was accepted, a later one fails after leaving: the person is told", async () => {
    const w = world();
    const monday = panel(w);
    monday.sendReport();
    await w.succeed(0);
    monday.leave();
    const friday = panel(w); // it happened again
    friday.sendReport();
    friday.leave();
    await w.fail(1);
    expect(w.sent).toHaveLength(2);
    expect(w.outbox.getSnapshot()).toHaveLength(1);
  });
});

describe("584 Close while Try again is still running", () => {
  test("RED the second failure is told", async () => {
    const w = world();
    w.outbox.keep(block(SAM), "Sam");
    const box = mountShimmed(SafetyNotices, { outbox: w.outbox });
    press(box.render(), "Try again");
    press(box.render(), "Close");
    await w.fail(0);
    expect(w.outbox.getSnapshot()).toHaveLength(1);
  });
});

describe("585 a success from the box and an older message on the screen", () => {
  test("RED on a call: the ended call no longer says that the person could not be blocked", async () => {
    const t = call();
    const layer = t.mount();
    t.outbox.keep(block(SAM), "Sam");
    const result = t.pressBlock(layer);
    await t.fail(0);
    await result;
    expect(t.note(layer)).toMatch(SAYS_IT);
    void t.outbox.retry(SAM, (id) => t.runtime.controller.blockPeer(id));
    await t.succeed(1);
    expect(t.outbox.getSnapshot()).toEqual([]);
    expect(t.note(layer)).toBeNull();
  });

  test("RED a report: the panel no longer shows the error of the same report", async () => {
    const w = world();
    w.outbox.keep(report(SAM), "Sam");
    const screen = panel(w);
    screen.sendReport();
    await w.fail(0);
    void w.outbox.retry(SAM);
    await w.succeed(1);
    expect(w.outbox.getSnapshot()).toEqual([]);
    expect(notice(screen.render()) ?? "").not.toMatch(/Can't reach/); // a cleared message is null, which toMatch refuses
  });
});

describe("checked and fine", () => {
  test("Try again sends exactly the same block and report, once each, also when pressed twice", async () => {
    const w = world();
    const screen = panel(w);
    screen.block();
    screen.sendReport();
    screen.leave();
    await w.fail(0);
    await w.fail(1);
    void w.outbox.retry(SAM);
    void w.outbox.retry(SAM);
    expect(w.sent.map((s) => [s.kind, s.input])).toEqual([0, 1, 0, 1].map((i) => [w.sent[i]!.kind, w.sent[i]!.input]));
    expect(w.sent).toHaveLength(4);
  });

  test.each([400, 404, 409, 429, 500, 503])("every status is kept (%s)", async (status) => {
    const w = world();
    const screen = panel(w);
    screen.block();
    screen.leave();
    await w.fail(0, new ApiError("internal", status));
    expect(w.outbox.getSnapshot()).toHaveLength(1);
  });

  test("a failure about Kim while Sam's Try again runs does not disturb it", async () => {
    const w = world();
    w.outbox.keep(block(SAM), "Sam");
    void w.outbox.retry(SAM);
    w.outbox.keep(block(KIM), "Kim");
    await w.fail(0);
    expect(w.outbox.getSnapshot().map((p) => [p.name, p.sending])).toEqual([["Sam", false], ["Kim", false]]);
  });
});

/**
 * T-033 S3f: what became of a block and what became of a report each have a line of their own (F-T-033-561), and the
 * smaller gaps F-T-033-601, 602 and 683.
 */
import type { AccountId, MessageId } from "@yaarian/shared";
import * as React from "react";
import { AccessibilityInfo, Platform, StyleSheet } from "react-native";

import { ApiError } from "../src/api/errors";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { Notice } from "../src/ui/kit";
import { SafetyPanel } from "../src/ui/ReportPanel";
import { BLOCK_FAILED_TEXT } from "../src/viewmodel/block";
import { errorText } from "../src/viewmodel/errorText";
import { safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
import { FRIEND } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { deferred } from "../test-support/storageFakes";

/** Effect cleanups: running a mount's own is that screen going away. */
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

const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => undefined);
// The panel announces with options (F-T-033-722); the texts below are the same ones.
jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((text) => AccessibilityInfo.announceForAccessibility(text));
afterEach(() => {
  mockCleanups.length = 0;
  announce.mockClear();
});

const SAM = FRIEND as AccountId;
const REPORTED = "Thanks, we received your report.";
const OFFLINE = errorText("network");

function world() {
  const sent: { input: unknown; reply: ReturnType<typeof deferred<void>> }[] = [];
  const request = jest.fn((input: unknown) => {
    const reply = deferred<void>();
    sent.push({ input, reply });
    return reply.promise;
  });
  const api = { block: request, report: request };
  const outbox = safetyOutboxFor(new SessionScope({ api: api as never, bus: new EventBus() }))!;
  const fail = async (index: number) => {
    sent[index]!.reply.reject(new ApiError("network", 0));
    await flush();
  };
  const succeed = async (index: number) => {
    sent[index]!.reply.resolve();
    await flush();
  };
  return { api, outbox, sent, fail, succeed };
}

type Found = React.ReactElement<Record<string, unknown>>;
function find(node: unknown, match: (element: Found) => boolean): Found[] {
  if (Array.isArray(node)) return node.flatMap((child) => find(child, match));
  if (!React.isValidElement(node)) return [];
  const element = node as Found;
  return [...(match(element) ? [element] : []), ...Object.values(element.props).flatMap((value) => find(value, match))];
}
const press = (tree: unknown, label: string) => (find(tree, (element) => element.props.label === label)[0]!.props.onPress as () => void)();

type PanelProps = Parameters<typeof SafetyPanel>[0];
function panel(w: ReturnType<typeof world>, overrides: Partial<PanelProps> = {}) {
  const onBlocked = jest.fn();
  const props: PanelProps = { api: w.api as never, target: { accountId: SAM, context: "chat" }, name: "Sam", outbox: w.outbox, onBlocked, ...overrides };
  const mounted = mountShimmed(SafetyPanel, props);
  const before = mockCleanups.length;
  mounted.render();
  const own = mockCleanups.splice(before);
  const render = () => mounted.render();
  const sendReport = (category = "Harassment") => {
    if (find(render(), (element) => element.props.label === "Send report").length === 0) press(render(), "Report");
    press(render(), category);
    press(render(), "Send report");
  };
  /** The two lines, block first. */
  const lines = () => find(render(), (element) => element.type === Notice).map((element) => element.props.text);
  return { onBlocked, render, lines, sendReport, block: () => press(render(), "Block"), leave: () => own.forEach((cleanup) => cleanup()) };
}

const held = (w: ReturnType<typeof world>) => w.outbox.getSnapshot().flatMap((person) => person.requests);

describe("601 a late refusal of an older, equal report is not a success", () => {
  test.each(["old first", "new first"])("two sends, %s: the newer failure is kept", async (order) => {
    const w = world();
    const first = panel(w);
    first.sendReport();
    first.sendReport();
    await w.succeed(1);
    first.leave();
    const second = panel(w);
    second.sendReport();
    second.leave();
    for (const index of order === "old first" ? [0, 2] : [2, 0]) await w.fail(index);
    expect(held(w)).toHaveLength(1);
  });

  test("the panel says nothing for the ignored one: a newer failure it shows stays", async () => {
    const w = world();
    const screen = panel(w);
    screen.sendReport();
    screen.sendReport();
    await w.succeed(1);
    screen.sendReport();
    await w.fail(2);
    announce.mockClear();
    await w.fail(0);
    expect(screen.lines()).toEqual([null, OFFLINE]);
    expect(announce).not.toHaveBeenCalled();
  });

  const formOpen = (screen: ReturnType<typeof panel>) => find(screen.render(), (element) => element.props.label === "Send report").length > 0;

  test("701 the report arrived and the latest, equal send is refused: thanked, and the form closes", async () => {
    const w = world();
    const screen = panel(w);
    screen.sendReport();
    await w.fail(0);
    screen.sendReport();
    w.outbox.sent({ kind: "report", report: w.sent[0]!.input as never }); // the first had arrived after all
    await w.fail(1);
    expect(screen.lines()).toEqual([null, REPORTED]);
    expect(formOpen(screen)).toBe(false);
  });

  test("701 no thanks while a newer report is unanswered, or over the failure of another", async () => {
    const w = world();
    const screen = panel(w);
    screen.sendReport();
    screen.sendReport("Hate");
    w.outbox.sent({ kind: "report", report: w.sent[0]!.input as never });
    await w.fail(0);
    expect(screen.lines()).toEqual([null, null]);
    screen.sendReport();
    await w.fail(1); // "Hate", unsent
    w.outbox.sent({ kind: "report", report: w.sent[2]!.input as never });
    await w.fail(2);
    expect(screen.lines()).toEqual([null, OFFLINE]);
    expect(formOpen(screen)).toBe(true);
  });

  test.each(["old first", "new first"])("an older Try again,%s: the newer failure is kept", async (order) => {
    const w = world();
    const first = panel(w);
    first.sendReport();
    first.leave();
    await w.fail(0);
    void w.outbox.retry(SAM);
    const second = panel(w);
    second.sendReport();
    await w.succeed(2);
    second.leave();
    const third = panel(w);
    third.sendReport();
    third.leave();
    for (const index of order === "old first" ? [1, 3] : [3, 1]) await w.fail(index);
    expect(held(w)).toHaveLength(1);
  });
});

describe("602 Try again sends what the box holds and drops no other failure", () => {
  const target = { accountId: SAM, context: "chat", messageId: "msg_AAAAAAAAAAAAAAAAAAAAAA" as MessageId } as const;

  test("a newer failure of the same message with another reason, said on screen, survives an older Try again", async () => {
    const w = world();
    const first = panel(w, { target });
    first.sendReport();
    first.leave();
    await w.fail(0);
    const second = panel(w, { target });
    second.sendReport("Hate");
    await w.fail(1);
    void w.outbox.retry(SAM);
    await w.succeed(2);
    expect(w.sent[2]!.input).toEqual(w.sent[0]!.input);
    second.leave();
    expect(held(w)).toEqual([{ kind: "report", report: w.sent[1]!.input }]);
  });
});

test("683 a report about the person and one about a message of theirs are two reports", async () => {
  const w = world();
  const target = { accountId: SAM, context: "chat" } as const;
  const general = panel(w, { target });
  general.sendReport();
  await w.fail(0);
  const message = panel(w, { target: { ...target, messageId: "msg_AAAAAAAAAAAAAAAAAAAAAA" as MessageId } });
  message.sendReport();
  await w.succeed(1);
  general.leave();
  message.leave();
  expect(held(w)).toEqual([{ kind: "report", report: w.sent[0]!.input }]);
});

describe("561 the block and the report each have a line of their own", () => {
  test.each(["chat", "profile", "call"] as const)("on the %s screen a received report leaves the failed block said, block first", async (context) => {
    const w = world();
    const blockPeer = context === "call" ? { blockPeer: async () => "failed" as const } : {};
    const screen = panel(w, { target: { accountId: SAM, context }, ...blockPeer });
    screen.sendReport();
    screen.block();
    await flush();
    if (context !== "call") await w.fail(1);
    const failed = context === "call" ? BLOCK_FAILED_TEXT : OFFLINE;
    expect(screen.lines()).toEqual([failed, null]);
    await w.succeed(0);
    expect(screen.lines()).toEqual([failed, REPORTED]);
  });

  test("starting a report or a block leaves the other line, and each success clears only its own failure", async () => {
    const w = world();
    const screen = panel(w);
    screen.block();
    await w.fail(0);
    screen.sendReport();
    expect(screen.lines()).toEqual([OFFLINE, null]);
    await w.fail(1);
    screen.block();
    expect(screen.lines()).toEqual([null, OFFLINE]); // a new attempt empties its own line only (F-T-033-702)
    await w.fail(2);
    expect(screen.lines()).toEqual([OFFLINE, OFFLINE]);
    w.outbox.sent({ kind: "block", accountId: SAM });
    expect(screen.lines()).toEqual([null, OFFLINE]);
    screen.block();
    w.outbox.sent({ kind: "block", accountId: SAM });
    await w.fail(3);
    expect(screen.lines()).toEqual(["Blocked.", OFFLINE]); // `block.applied` had come first, so it had worked
  });

  test("a failed block stays when a report's failure is cleared", async () => {
    const w = world();
    const screen = panel(w);
    screen.block();
    await w.fail(0);
    screen.sendReport();
    await w.fail(1);
    screen.sendReport();
    await w.succeed(2);
    expect(screen.lines()).toEqual([OFFLINE, REPORTED]);
  });

  test("Android: each line is a polite live region that is there before it has anything to say", () => {
    const empty = Notice({ text: null, live: true }) as Found;
    expect(empty.props.accessibilityLiveRegion).toBe("polite");
    expect(empty.props.children).toBe("");
    expect(Notice({ text: null })).toBeNull();
    const screen = panel(world());
    expect(find(screen.render(), (element) => element.type === Notice).map((element) => element.props.live)).toEqual([true, true]);
  });

  test("iOS: a new attempt's answer is announced, also with the same words; an unchanged line is not read again", async () => {
    const w = world();
    const screen = panel(w);
    screen.block();
    await w.fail(0);
    screen.sendReport();
    await w.fail(1);
    screen.sendReport();
    await w.fail(2);
    expect(announce.mock.calls).toEqual([[OFFLINE], [OFFLINE], [OFFLINE]]);
    announce.mockClear();
    screen.sendReport();
    screen.sendReport();
    await w.fail(3);
    await w.fail(4);
    expect(announce.mock.calls).toEqual([[OFFLINE]]);
  });

  test("706 a success of another report leaves the failure the line is about", async () => {
    const w = world();
    const screen = panel(w);
    screen.sendReport();
    await w.fail(0);
    screen.sendReport("Hate");
    await w.fail(1);
    w.outbox.sent({ kind: "report", report: w.sent[0]!.input as never });
    expect(screen.lines()).toEqual([null, OFFLINE]);
  });

  test("705 an empty live line takes no room and is still there", () => {
    const style = (text: string | null) => StyleSheet.flatten((Notice({ text, live: true }) as Found).props.style as never) as Record<string, unknown>;
    expect(style(null)).toMatchObject({ position: "absolute", width: 1, height: 1 });
    expect(style("x").position).toBeUndefined();
    expect(style("x").height).toBeUndefined();
  });

  test("Android announces nothing by hand: the live region does it", async () => {
    const os = jest.replaceProperty(Platform, "OS", "android");
    const w = world();
    const screen = panel(w);
    screen.block();
    await w.fail(0);
    expect(announce).not.toHaveBeenCalled();
    os.restore();
  });

  test("a failure after the person has left is not announced: the box has it", async () => {
    const w = world();
    const screen = panel(w);
    screen.block();
    screen.leave();
    await w.fail(0);
    expect(announce).not.toHaveBeenCalled();
    expect(w.outbox.getSnapshot()).toHaveLength(1);
  });
});

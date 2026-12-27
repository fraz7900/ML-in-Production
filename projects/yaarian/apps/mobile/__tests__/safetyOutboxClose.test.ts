import assert from "node:assert/strict";
import type { AccountId, MessageId } from "@yaarian/shared";
import * as React from "react";

import { ApiClient } from "../src/api/client";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { SafetyPanel } from "../src/ui/ReportPanel";
import { ReportWords } from "../src/ui/ReportWords";
import { SafetyOutbox, safetyOutboxFor, type SafetyRequest } from "../src/viewmodel/safetyOutbox";
import { FRIEND } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";
import { makeGuardClock } from "../test-support/safetyHelpers";
import { deferred } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);

const accountId = FRIEND as AccountId;
const messageId = "msg_AAAAAAAAAAAAAAAAAAAAAA" as MessageId;
const report = { kind: "report", report: {
  targetAccountId: accountId, context: "chat", messageId, category: "harassment", text: "These words belong to the closed session.",
} } satisfies SafetyRequest;
const block: SafetyRequest = { kind: "block", accountId };

function setup() {
  const api = { report: jest.fn(async () => undefined), block: jest.fn(async () => undefined), lateSuccess: new Set() };
  return { api, box: new SafetyOutbox(api as never, new EventBus()) };
}

function retainedEntries(box: SafetyOutbox): string[] {
  return Object.entries(box)
    .filter(([, value]) => (value instanceof Map || value instanceof Set) && value.size > 0)
    .map(([name]) => name);
}

interface PanelProps {
  children?: unknown;
  label?: string;
  disabled?: boolean;
  onPress?: () => void;
  onChange?: (value: string) => void;
}

function panelElements(node: unknown): React.ReactElement<PanelProps>[] {
  if (Array.isArray(node)) return node.flatMap(panelElements);
  if (!React.isValidElement<PanelProps>(node)) return [];
  return [node, ...panelElements(node.props.children)];
}

function drawReport() {
  jest.useFakeTimers();
  const reply = deferred<Response>();
  const fetchImpl = jest.fn<Promise<Response>, Parameters<typeof fetch>>(() => reply.promise);
  const api = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => "token", fetchImpl });
  const scope = new SessionScope({ api, bus: new EventBus(), pin: (live) => api.forSession("token", {}, { live }) });
  const box = safetyOutboxFor(scope)!;
  const clock = makeGuardClock();
  const panel = mountShimmed(SafetyPanel, {
    api: scope.api, outbox: box, target: { accountId, context: "chat", messageId },
    now: clock.now, onBlocked: jest.fn(), openOnly: true,
  }, { followDeps: true });
  const elements = () => panelElements(panel.render());
  const button = (label: string) => elements().find(({ props }) => props.label === label)!.props;
  clock.pass();
  button("Harassment").onPress!();
  elements().find(({ type }) => type === ReportWords)!.props.onChange!(report.report.text);
  clock.pass();
  const send = button("Send report");
  expect(send.disabled).not.toBe(true);
  const answer = async () => {
    reply.resolve(new Response(null, { status: 204 }));
    await jest.advanceTimersByTimeAsync(0);
  };
  return { box, scope, clock, fetchImpl, answer, tap: send.onPress!, unmount: panel.unmount };
}

afterEach(() => jest.useRealTimers());

test.each([report, block])("a stale $kind start leaves a closed outbox empty", (request) => {
  const { box } = setup();
  box.close();

  const since = box.started(request);
  box.settled(since);
  box.keep(request, "Sam", since);

  assert.deepEqual({ since, entries: retainedEntries(box), people: box.getSnapshot() }, { since: 0, entries: [], people: [] });
});

test.each(["block", "report"] as const)("closing during the %s retry notice prevents either send", async (notice) => {
  const { api, box } = setup();
  if (notice === "block") box.keep(block, "Sam", box.started(block));
  const since = box.started(report);
  box.settled(since);
  box.keep(report, "Sam", since);

  let closedAtNotice = false;
  const unsubscribe = box.subscribe(() => {
    const noticed = notice === "block" ? box.getSnapshot()[0]?.sending : box.getReportOnWay();
    if (!noticed) return;
    closedAtNotice = true;
    unsubscribe();
    box.close();
  });

  const retry = box.retry(accountId);
  const entries = retainedEntries(box);
  await retry;

  assert.deepEqual({ closedAtNotice, entries, reportOnWay: box.getReportOnWay(), blockCalls: api.block.mock.calls.length, reportCalls: api.report.mock.calls.length }, {
    closedAtNotice: true, entries: [], reportOnWay: false, blockCalls: 0, reportCalls: 0,
  });
  expect(box.getSnapshot()).toEqual([]);
});

test.each(["outbox close", "sign-out drain"])("two presses of the same drawn report around %s send one request", async (when) => {
  const { box, scope, clock, fetchImpl, answer, tap, unmount } = drawReport();
  const gate = deferred<void>();
  scope.owned("wait", () => ({ finish: () => gate.promise, close: () => undefined }));
  tap();
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  expect(box.getReportOnWay()).toBe(true);
  clock.pass();

  if (when === "outbox close") box.close();
  const draining = when === "sign-out drain" ? scope.drain() : undefined;
  if (draining !== undefined) expect(scope.state).toBe("draining");
  tap();
  const callCount = fetchImpl.mock.calls.length;
  await answer();
  const reportOnWay = box.getReportOnWay();
  gate.resolve();
  await draining;
  scope.close();
  unmount();

  assert.deepEqual({ callCount, reportOnWay, entries: retainedEntries(box) },
    { callCount: 1, reportOnWay: false, entries: [] });
});

test("the first press of a drawn report during sign-out drain still sends", async () => {
  const { box, scope, fetchImpl, answer, tap, unmount } = drawReport();
  const gate = deferred<void>();
  scope.owned("wait", () => ({ finish: () => gate.promise, close: () => undefined }));
  const draining = scope.drain();
  expect(scope.state).toBe("draining");
  tap();
  const callCount = fetchImpl.mock.calls.length;
  await answer();
  const reportOnWay = box.getReportOnWay();
  gate.resolve();
  await draining;
  unmount();

  assert.deepEqual({ callCount, reportOnWay }, { callCount: 1, reportOnWay: false });
});

test("closing during started's outbox notice returns zero and retains nothing", () => {
  const { box } = setup();
  const unsubscribe = box.subscribe(() => {
    unsubscribe();
    box.close();
  });

  const since = box.started(report);
  const entries = retainedEntries(box);
  box.settled(since);
  box.keep(report, "Sam", since);
  assert.deepEqual({ since, entries, after: retainedEntries(box) }, { since: 0, entries: [], after: [] });
});

test("closing during a retry's attempt notice prevents the request", async () => {
  const { api, box } = setup();
  const since = box.started(report);
  box.settled(since);
  box.keep(report, "Sam", since);
  let closedAtAttempt = false;
  const unsubscribe = box.subscribe(() => {
    if (!box.messageReported(messageId)) return;
    closedAtAttempt = true;
    unsubscribe();
    box.close();
  });

  await box.retry(accountId);
  assert.deepEqual({
    closedAtAttempt, calls: api.report.mock.calls.length, entries: retainedEntries(box), reportOnWay: box.getReportOnWay(),
  }, { closedAtAttempt: true, calls: 0, entries: [], reportOnWay: false });
});

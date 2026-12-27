import assert from "node:assert/strict";
import type { AccountId, MessageId } from "@yaarian/shared";

import { EventBus } from "../src/events/bus";
import { SafetyOutbox, type SafetyRequest } from "../src/viewmodel/safetyOutbox";
import { FRIEND } from "../test-support/fixtures";

const accountId = FRIEND as AccountId;
const messageId = "msg_AAAAAAAAAAAAAAAAAAAAAA" as MessageId;
const report: SafetyRequest = { kind: "report", report: {
  targetAccountId: accountId, context: "chat", messageId, category: "harassment", text: "These words belong to the closed session.",
} };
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
  const duringRetry = { entries: retainedEntries(box), reportOnWay: box.getReportOnWay() };
  await retry;

  assert.deepEqual({ closedAtNotice, duringRetry, blockCalls: api.block.mock.calls.length, reportCalls: api.report.mock.calls.length }, {
    closedAtNotice: true, duringRetry: { entries: [], reportOnWay: false }, blockCalls: 0, reportCalls: 0,
  });
  expect(box.getSnapshot()).toEqual([]);
});

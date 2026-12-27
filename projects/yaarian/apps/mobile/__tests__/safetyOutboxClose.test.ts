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

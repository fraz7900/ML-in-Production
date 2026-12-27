import assert from "node:assert/strict";
import { SafetyOutbox, type SafetyRequest } from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";

const outbox = () => new SafetyOutbox(
  { block: async () => undefined, report: async () => undefined },
  { subscribe: () => () => undefined },
);
const report = (text: string): SafetyRequest => ({
  kind: "report", report: { targetAccountId: "acct_BBBBBBBBBBBBBBBBBBBBBB" as never, context: "profile", category: "harassment", text },
});
const outer = report("outer");
const inner = report("inner");

{
  const box = outbox();
  box.onSent((request) => {
    if (request === outer) {
      assert.equal(box.claimThanks(), true);
      box.sent(inner, false);
      assert.equal(box.claimThanks(), false);
    }
  });
  box.sent(outer, true);
  assert.equal(box.getWaitingThanks(), null);
}

{
  const box = outbox();
  box.onSent((request) => {
    if (request === outer) box.sent(inner, false);
    else assert.equal(box.claimThanks(), true);
  });
  box.sent(outer, true);
  assert.deepEqual(box.getWaitingThanks(), { id: 1, said: false });
}

{
  const box = outbox();
  box.onSent(() => box.close());
  box.sent(outer, true);
  assert.equal(box.getWaitingThanks(), null);
}

console.log("Three synchronous reentrancy and closure orders passed.");

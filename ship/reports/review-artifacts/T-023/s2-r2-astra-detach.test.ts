// Copy to apps/mobile/__tests__ and run in band.
// Negative control in a scratch copy of consentSync.ts: replace this.views - 1 with this.views.
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { consentSyncFor } from "../src/viewmodel/consentSync";
import { FRIENDSHIP } from "../test-support/fixtures";
import { consentFake, consentState } from "../test-support/scopeHarness";

it("602 last of two views detaches and a later mount can enable again", async () => {
  const fake = consentFake();
  const scope = new SessionScope({api: fake.api as never, bus: new EventBus()});
  const sync = consentSyncFor(scope, FRIENDSHIP)!;
  sync.attach();
  sync.attach();
  const read = sync.load();
  fake.gets[0]!.resolve(consentState(false));
  await read;
  sync.dispose();
  sync.dispose();
  const notify = jest.fn();
  const unsubscribe = sync.subscribe(notify);
  sync.onEvent(consentState(true));
  expect(fake.gets).toHaveLength(1);
  expect(notify).not.toHaveBeenCalled();
  sync.attach();
  sync.flip(true);
  expect(fake.puts.map(put => put.enabled)).toEqual([true]);
  unsubscribe();
  scope.close();
});

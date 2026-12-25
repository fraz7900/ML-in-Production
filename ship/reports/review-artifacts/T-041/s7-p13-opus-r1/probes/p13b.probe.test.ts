// P13b: the switch in orders its tests do not name, and what a card that comes back shows.
import { ApiError } from "../../../projects/yaarian/apps/mobile/src/api/errors";
import { createOwnState } from "../../../projects/yaarian/apps/mobile/src/practice/ownState";
import type { OwnReply } from "../../../projects/yaarian/apps/mobile/src/practice/practiceApi";
import { createPracticeCard } from "../../../projects/yaarian/apps/mobile/src/viewmodel/practiceCard";
import { req } from "../../../projects/yaarian/apps/mobile/test-support/askHarness";
import { settle } from "../../../projects/yaarian/apps/mobile/test-support/callFakes";
import { deferred } from "../../../projects/yaarian/apps/mobile/test-support/storageFakes";

const reply = (requestsOn: boolean): OwnReply => ({ state: "ready", requestsOn });
async function store() {
  const reads: ReturnType<typeof deferred<OwnReply>>[] = [];
  const saves: ReturnType<typeof deferred<OwnReply>>[] = [];
  const own = createOwnState(
    () => (reads.push(deferred<OwnReply>()), reads.at(-1)!.promise),
    () => (saves.push(deferred<OwnReply>()), saves.at(-1)!.promise),
  );
  own.read();
  reads[0]!.resolve(reply(true));
  await settle();
  return { own, reads, saves, see: () => [own.requestsOn(), own.saving()] };
}

describe("the switch", () => {
  it("a read that left before the change and is answered after it says nothing", async () => {
    const t = await store();
    t.own.refresh();
    void t.own.setRequests(false);
    t.saves[0]!.resolve(reply(false));
    await settle();
    t.reads[1]!.resolve(reply(true));
    await settle();
    expect(t.see()).toEqual([false, false]);
  });

  it("503 and the read fails too: the old position, and the next front shows what is stored", async () => {
    const t = await store();
    const done = t.own.setRequests(false);
    t.saves[0]!.reject(new ApiError("internal", 503));
    await settle();
    t.reads[1]!.reject(new ApiError("network", 0));
    await settle();
    expect([await done, t.see()]).toEqual([expect.any(ApiError), [true, false]]);
    t.own.refresh();
    t.reads[2]!.resolve(reply(false));
    await settle();
    expect(t.see()).toEqual([false, false]);
  });

  it("a front while the read after a 5xx is out: one more read follows, and the newest counts", async () => {
    const t = await store();
    void t.own.setRequests(false);
    t.saves[0]!.reject(new ApiError("internal", 500));
    await settle();
    t.own.refresh();
    expect(t.reads).toHaveLength(2);
    t.reads[1]!.resolve(reply(true));
    await settle();
    expect(t.reads).toHaveLength(3);
    t.reads[2]!.resolve(reply(false));
    await settle();
    expect(t.see()).toEqual([false, false]);
  });

  it("a read that fails does not stop later ones; after the session nothing is read", async () => {
    const t = await store();
    t.own.refresh();
    t.own.refresh();
    t.reads[1]!.reject(new ApiError("network", 0));
    await settle();
    expect(t.reads).toHaveLength(3);
    t.own.refresh();
    t.own.close();
    t.reads[2]!.resolve(reply(false));
    await settle();
    expect([t.reads.length, t.own.requestsOn()]).toEqual([3, null]);
  });
});

it("a card put away after a refused microphone comes back without that sentence", async () => {
  const card = req({ id: `treq_${"C".repeat(22)}` });
  let snapshot: Record<string, unknown> = { card, name: "kite_runner", inCall: false, more: 0, connecting: false, text: null, answering: null };
  const heard: (() => void)[] = [];
  const timers: (() => void)[] = [];
  const show = (next: object) => { snapshot = { ...snapshot, ...next }; heard.forEach((tell) => tell()); };
  const door = { snapshot: () => snapshot, subscribe: (tell: () => void) => (heard.push(tell), () => undefined),
    microphone: async () => false, notNow: () => show({ card: null }), yes: jest.fn() };
  const model = createPracticeCard(door as never, (run) => (timers.push(run), () => undefined));
  model.start();
  const second = () => timers.at(-1)!();
  second();
  model.yes(card.id);
  await settle();
  const before = model.get() as { noMicrophone: string | null };
  expect([before.noMicrophone === null, model.reported(card.id)]).toEqual([false, null]);
  second();
  expect(model.reported(card.id)).toBe(card);
  model.notNow(card.id);
  show({ card });
  expect((model.get() as { noMicrophone: string | null }).noMicrophone).toBeNull();
});

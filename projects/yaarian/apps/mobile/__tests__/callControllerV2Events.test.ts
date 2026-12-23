import type { ServerEvent, ServerEventV2 } from "@yaarian/shared";

import { createCallRuntime } from "../src/calls/callRuntime";
import { createUnavailableNative } from "../src/calls/nativeBridges";
import { EventBus, type BusEvent } from "../src/events/bus";
import { CALL_ID, FRIEND, FakeApi, FakeClock, ME, blockEvent, callEvent, endedEvent, incoming, makeHarness, ringing, ringingOutgoing, settle, type Harness } from "../test-support/callFakes";
import { FakeRoom, type Log } from "../test-support/mediaFakes";

/** D-152: a v2 session publishes `ServerEventV2`; the call controller dispatches on `type` and ignores `v`. */
type Wrap = (event: ServerEvent) => BusEvent;
const asV1: Wrap = (event) => event;
const asV2: Wrap = (event) => ({ ...event, v: 2 }) as ServerEventV2;

/** The offer body is irrelevant to the call controller; only the `type` and the v2 shape matter. */
const consentOfferEvent: ServerEventV2 = { v: 2, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", type: "consent.updated", offer: { friendshipId: "fshp_AAAAAAAAAAAAAAAAAAAAAA", mine: false, mutual: false, warmedUp: false } } as never;

interface Scenario {
  name: string;
  expectedPhase: string;
  drive: (h: Harness, wrap: Wrap) => Promise<void>;
}

const outgoingThen = (event: (h: Harness) => ServerEvent): Scenario["drive"] => async (h, wrap) => {
  await ringingOutgoing(h);
  h.controller.handleEvent(wrap(event(h)));
  await settle();
};

const SCENARIOS: readonly Scenario[] = [
  { name: "call.ringing", expectedPhase: "incomingRinging", drive: async (h, wrap) => h.controller.handleEvent(wrap(ringing(incoming(h.clock)))) },
  { name: "call.accepted (the caller starts joining)", expectedPhase: "joining", drive: outgoingThen(() => callEvent("call.accepted")) },
  { name: "call.declined", expectedPhase: "ended", drive: outgoingThen(() => callEvent("call.declined")) },
  { name: "call.expired", expectedPhase: "ended", drive: outgoingThen(() => callEvent("call.expired")) },
  { name: "call.cancelled", expectedPhase: "ended", drive: outgoingThen(() => callEvent("call.cancelled")) },
  { name: "call.ended", expectedPhase: "ended", drive: outgoingThen(() => endedEvent()) },
  { name: "block.applied for the peer", expectedPhase: "ended", drive: outgoingThen(() => blockEvent(FRIEND)) },
];

async function outcome(scenario: Scenario, wrap: Wrap) {
  const h = makeHarness();
  await scenario.drive(h, wrap);
  return { snapshot: h.controller.snapshot(), log: [...h.log], joins: h.media.joins.length };
}

describe("call events of a v2 session", () => {
  it.each(SCENARIOS)("$name behaves exactly like its v1 twin", async (scenario) => {
    const v1 = await outcome(scenario, asV1);
    const v2 = await outcome(scenario, asV2);
    expect(v1.snapshot.phase).toBe(scenario.expectedPhase);
    expect(v2).toEqual(v1);
  });

  it("ignores a v2 consent.updated offer: nothing changes and nothing is sent", async () => {
    const h = makeHarness();
    await ringingOutgoing(h);
    const before = h.controller.snapshot();
    const log = [...h.log];
    h.controller.handleEvent(consentOfferEvent);
    await settle();
    expect(h.controller.snapshot()).toEqual(before);
    expect(h.log).toEqual(log);
  });

  it("the runtime hands a v2 ring from the event bus to its controller", () => {
    const log: Log = [];
    const clock = new FakeClock();
    const bus = new EventBus();
    const runtime = createCallRuntime({
      api: new FakeApi(log, { mode: "auto", now: clock.now }),
      bus,
      selfId: ME,
      environment: "production",
      blockPeer: async () => undefined,
      native: createUnavailableNative({ guard: { isInstalled: () => true, protect: () => undefined }, sdk: { setLogLevel: () => undefined }, createRoom: () => new FakeRoom(log) }),
      now: clock.now,
      setTimer: clock.setTimer,
    });
    bus.publish(asV2(ringing(incoming(clock))));
    expect(runtime.controller.snapshot()).toMatchObject({ phase: "incomingRinging", callId: CALL_ID });
  });
});

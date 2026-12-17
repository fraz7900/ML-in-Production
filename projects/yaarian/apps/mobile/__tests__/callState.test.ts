import type { ServerEvent } from "@yaarian/shared";

import {
  INITIAL_MACHINE,
  speakingView,
  step,
  type CallInput,
  type CallMachine,
  type Effect,
} from "../src/viewmodel/callState";
import { CALLS_UNAVAILABLE_TEXT, errorText } from "../src/viewmodel/errorText";
import { WARMUP_LOCKED_TEXT } from "../src/viewmodel/consent";
import { CALL_ID, FRIEND, ME, makeCall } from "../test-support/fixtures";

const NOW = Date.parse("2026-12-16T12:00:05.000Z");
const evt = (event: Record<string, unknown>) =>
  ({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", ...event }) as unknown as ServerEvent;
const server = (event: Record<string, unknown>): CallInput => ({ type: "server", event: evt(event) });

interface Run {
  machine: CallMachine;
  effects: Effect[];
}

/** Feeds inputs in order, collecting every effect. */
function run(inputs: readonly CallInput[], start: CallMachine = INITIAL_MACHINE, nowMs = NOW): Run {
  return inputs.reduce<Run>(
    (state, input) => {
      const result = step(state.machine, input, ME, nowMs);
      return { machine: result.machine, effects: [...state.effects, ...result.effects] };
    },
    { machine: start, effects: [] },
  );
}

const incomingRing = server({ type: "call.ringing", call: makeCall({ caller: FRIEND, callee: ME }) });
const started = (...rest: CallInput[]) => run([{ type: "startRequested", seq: 1 }, ...rest]);

describe("call machine: ringing and phases", () => {
  it("rings the callee and shows an outgoing screen for the caller", () => {
    expect(run([incomingRing]).machine.phase.kind).toBe("incoming");
    const outgoing = started({ type: "startResult", seq: 1, call: makeCall() });
    expect(outgoing.machine.phase.kind).toBe("outgoing");
  });

  it("ignores a ring that has already expired and a ring during another call", () => {
    expect(run([incomingRing], INITIAL_MACHINE, Date.parse("2026-12-16T12:01:01.000Z")).machine.phase.kind).toBe("idle");
    const busy = run([incomingRing, server({ type: "call.ringing", call: makeCall({ id: "call_ZZZZZZZZZZZZZZZZZZZZZZ", caller: FRIEND, callee: ME }) })]);
    expect(busy.machine.phase).toMatchObject({ kind: "incoming", call: { id: CALL_ID } });
  });

  it("goes active on accept", () => {
    const result = started({ type: "startResult", seq: 1, call: makeCall() }, server({ type: "call.accepted", callId: CALL_ID }));
    expect(result.machine.phase.kind).toBe("active");
  });
});

describe("call machine: races", () => {
  it("a delayed REST 'accepted' reply cannot resurrect a call a terminal event already ended", () => {
    const result = run([
      incomingRing,
      server({ type: "call.ended", callId: CALL_ID, reason: "ended" }),
      { type: "rest", call: makeCall({ caller: FRIEND, callee: ME, state: "accepted" }) },
    ]);
    expect(result.machine.phase.kind).toBe("ended");
    expect(result.machine.terminal).toContain(CALL_ID);
  });

  it("a REST reply for another call id changes nothing", () => {
    const base = run([incomingRing]);
    const result = run([{ type: "rest", call: makeCall({ id: "call_ZZZZZZZZZZZZZZZZZZZZZZ", state: "ended" }) }], base.machine);
    expect(result.machine.phase).toBe(base.machine.phase);
  });

  it("a REST reply can only move a call forward, never back to ringing", () => {
    const accepted = started({ type: "startResult", seq: 1, call: makeCall({ state: "accepted" }) });
    const result = run([{ type: "rest", call: makeCall({ state: "ringing" }) }], accepted.machine);
    expect(result.machine.phase.kind).toBe("active");
  });

  it("an early call.accepted (before the start response) is buffered and replayed, not lost", () => {
    const result = started(server({ type: "call.accepted", callId: CALL_ID }), { type: "startResult", seq: 1, call: makeCall() });
    expect(result.machine.phase.kind).toBe("active");
    expect(result.machine.early).toEqual([]);
  });

  it("an early terminal event wins over the start response", () => {
    const result = started(server({ type: "call.declined", callId: CALL_ID }), { type: "startResult", seq: 1, call: makeCall() });
    expect(result.machine.phase).toMatchObject({ kind: "ended", message: "Call declined" });
  });

  it("an early event for a different id becomes a reconcile effect", () => {
    const other = "call_ZZZZZZZZZZZZZZZZZZZZZZ";
    const result = started(server({ type: "call.accepted", callId: other }), { type: "startResult", seq: 1, call: makeCall() });
    expect(result.effects).toContainEqual({ kind: "reconcile", callId: other });
  });

  it("a stale start result (user left meanwhile) cancels the orphaned call", () => {
    const result = started({ type: "localEnd" }, { type: "startResult", seq: 1, call: makeCall() });
    expect(result.machine.phase.kind).toBe("idle");
    expect(result.effects).toContainEqual({ kind: "hangup", callId: CALL_ID, action: "cancel" });
  });

  it("an event for an unknown call id asks to reconcile instead of guessing", () => {
    const result = run([server({ type: "call.accepted", callId: CALL_ID })]);
    expect(result.machine.phase.kind).toBe("idle");
    expect(result.effects).toEqual([{ kind: "reconcile", callId: CALL_ID }]);
  });

  it("a replayed terminal id is a no-op and the terminal list is bounded", () => {
    const first = run([incomingRing, server({ type: "call.cancelled", callId: CALL_ID })]);
    const again = run([server({ type: "call.accepted", callId: CALL_ID })], first.machine);
    expect(again.effects).toEqual([]);
    let machine = INITIAL_MACHINE;
    for (let i = 0; i < 40; i += 1) {
      machine = step(machine, { type: "restGone", callId: `call_${String(i).padStart(22, "X")}` }, ME, NOW).machine;
    }
    expect(machine.terminal).toHaveLength(32);
  });

  it("the first terminal reason wins", () => {
    const result = run([incomingRing, server({ type: "call.cancelled", callId: CALL_ID }), server({ type: "call.ended", callId: CALL_ID, reason: "ended" })]);
    expect(result.machine.phase).toMatchObject({ kind: "ended", message: "Call cancelled" });
  });

  it("reconciles the tracked call when the socket reopens, and treats a 404 as ended", () => {
    const active = started({ type: "startResult", seq: 1, call: makeCall({ state: "accepted" }) });
    expect(run([{ type: "socketOpened" }], active.machine).effects).toEqual([{ kind: "reconcile", callId: CALL_ID }]);
    const gone = run([{ type: "restGone", callId: CALL_ID }], active.machine);
    expect(gone.machine.phase.kind).toBe("ended");
    expect(gone.effects).toEqual([{ kind: "teardownMedia" }]);
  });
});

describe("call machine: leaving", () => {
  it("localEnd tears media down and ends locally before any REST result", () => {
    const active = started({ type: "startResult", seq: 1, call: makeCall({ state: "accepted" }) });
    const result = run([{ type: "localEnd" }], active.machine);
    expect(result.machine.phase.kind).toBe("ended");
    expect(result.effects).toEqual([{ kind: "teardownMedia" }, { kind: "hangup", callId: CALL_ID, action: "end" }]);
  });

  it("uses decline for an incoming ring and cancel for an outgoing one", () => {
    expect(run([incomingRing, { type: "localEnd" }]).effects).toContainEqual({ kind: "hangup", callId: CALL_ID, action: "decline" });
    expect(started({ type: "startResult", seq: 1, call: makeCall() }, { type: "localEnd" }).effects).toContainEqual({
      kind: "hangup",
      callId: CALL_ID,
      action: "cancel",
    });
  });

  it("dismiss returns to idle only from ended", () => {
    const ended = run([incomingRing, server({ type: "call.ended", callId: CALL_ID, reason: "ended" })]);
    expect(run([{ type: "dismiss" }], ended.machine).machine.phase.kind).toBe("idle");
  });
});

describe("speaking and error text", () => {
  it("maps speaking indicators from the active speakers", () => {
    expect(speakingView([])).toEqual({ me: false, friend: false });
    expect(speakingView([{ isLocal: true }, { isLocal: false }])).toEqual({ me: true, friend: true });
  });

  it("uses the warm-up text for not_warmed_up", () => {
    expect(errorText("not_warmed_up")).toBe(WARMUP_LOCKED_TEXT);
  });

  it("gives one identical message for every reason that could expose the friend's settings", () => {
    for (const code of ["no_mutual_consent", "receiving_off", "quiet_hours"] as const) {
      expect(errorText(code)).toBe(CALLS_UNAVAILABLE_TEXT);
    }
    expect(CALLS_UNAVAILABLE_TEXT).toBe("This friend isn't taking calls right now");
  });

  it("never names a block, suspension or the friend's toggle", () => {
    for (const code of ["blocked", "suspended", "not_adult", "not_friends", "not_participant"] as const) {
      expect(errorText(code)).not.toMatch(/block|suspend|toggle|report/i);
    }
  });
});

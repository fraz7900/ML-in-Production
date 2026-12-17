import type { ServerEvent } from "@yaarian/shared";

import { callReducer, IDLE, shouldRequestToken, speakingView } from "../src/viewmodel/callState";
import { CALLS_UNAVAILABLE_TEXT, errorText } from "../src/viewmodel/errorText";
import { WARMUP_LOCKED_TEXT } from "../src/viewmodel/consent";
import { CALL_ID, FRIEND, ME, makeCall } from "../test-support/fixtures";

const NOW = Date.parse("2026-12-16T12:00:05.000Z");
const evt = (event: Record<string, unknown>) =>
  ({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", ...event }) as unknown as ServerEvent;

describe("call phase reducer", () => {
  it("rings the callee and shows an outgoing screen for the caller", () => {
    const ring = evt({ type: "call.ringing", call: makeCall({ caller: FRIEND, callee: ME }) });
    expect(callReducer(IDLE, { type: "server", event: ring }, ME, NOW).kind).toBe("incoming");
    expect(callReducer(IDLE, { type: "call", call: makeCall() }, ME, NOW).kind).toBe("outgoing");
  });

  it("ignores a ring that has already expired and a ring during another call", () => {
    const late = evt({ type: "call.ringing", call: makeCall({ caller: FRIEND, callee: ME }) });
    const afterWindow = Date.parse("2026-12-16T12:01:01.000Z");
    expect(callReducer(IDLE, { type: "server", event: late }, ME, afterWindow)).toBe(IDLE);
    const active = callReducer(IDLE, { type: "call", call: makeCall({ state: "accepted" }) }, ME, NOW);
    expect(callReducer(active, { type: "server", event: late }, ME, NOW)).toBe(active);
  });

  it("goes active on accept, requesting a token only then", () => {
    const outgoing = callReducer(IDLE, { type: "call", call: makeCall() }, ME, NOW);
    expect(shouldRequestToken(outgoing)).toBe(false);
    const accepted = callReducer(outgoing, { type: "server", event: evt({ type: "call.accepted", callId: CALL_ID }) }, ME, NOW);
    expect(accepted.kind).toBe("active");
    expect(shouldRequestToken(accepted)).toBe(true);
  });

  it("ends with generic text on expiry and end, and ignores other call ids", () => {
    const outgoing = callReducer(IDLE, { type: "call", call: makeCall() }, ME, NOW);
    const expired = callReducer(outgoing, { type: "server", event: evt({ type: "call.expired", callId: CALL_ID }) }, ME, NOW);
    expect(expired).toMatchObject({ kind: "ended", message: "The call wasn't answered in time" });
    const other = evt({ type: "call.ended", callId: "call_ZZZZZZZZZZZZZZZZZZZZZZ", reason: "ended" });
    expect(callReducer(outgoing, { type: "server", event: other }, ME, NOW)).toBe(outgoing);
    const ended = callReducer(outgoing, { type: "server", event: evt({ type: "call.ended", callId: CALL_ID, reason: "ended" }) }, ME, NOW);
    expect(ended).toMatchObject({ kind: "ended", message: "Call ended" });
    expect(callReducer(ended, { type: "dismiss" }, ME, NOW)).toBe(IDLE);
  });

  it("maps speaking indicators from the active speakers", () => {
    expect(speakingView([])).toEqual({ me: false, friend: false });
    expect(speakingView([{ isLocal: true }, { isLocal: false }])).toEqual({ me: true, friend: true });
  });
});

describe("error text", () => {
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

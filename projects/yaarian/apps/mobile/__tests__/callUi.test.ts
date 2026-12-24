import type { CallPhase, CallSnapshot, EndedReason } from "../src/calls/callTypes";
import { callOverlayModel, endedText, runCallAction } from "../src/viewmodel/callUi";
import { CALL_ID, FRIEND } from "../test-support/callFakes";

const snap = (overrides: Partial<CallSnapshot> = {}): CallSnapshot => ({
  phase: "idle",
  gen: 7,
  callId: CALL_ID,
  role: "caller",
  peerId: FRIEND,
  friendshipId: "fshp_CCCCCCCCCCCCCCCCCCCCCC",
  endedReason: null,
  overlay: true,
  ringExpiresAtMs: null,
  connected: false,
  peerAbsence: null,
  ...overrides,
});
const options = { peerLabel: "Sana", acceptEnabled: true };
const keys = (phase: CallPhase, overrides: Partial<CallSnapshot> = {}, opts = options) =>
  callOverlayModel(snap({ phase, ...overrides }), opts)?.actions.map((action) => action.key);

describe("call overlay model", () => {
  test("nothing shows while idle or when the snapshot hides the overlay", () => {
    expect(callOverlayModel(snap({ phase: "idle" }), options)).toBeNull();
    expect(callOverlayModel(snap({ phase: "ended", endedReason: "expired", overlay: false }), options)).toBeNull();
  });

  test("an outgoing call can only be cancelled", () => {
    expect(keys("outgoingStarting", { callId: null })).toEqual(["cancel"]);
    expect(keys("outgoingRinging")).toEqual(["cancel"]);
    expect(callOverlayModel(snap({ phase: "outgoingRinging" }), options)?.status).toBe("Ringing Sana…");
  });

  test("an incoming ring offers Accept and Decline when Accept is enabled", () => {
    expect(keys("incomingRinging", { role: "callee" })).toEqual(["accept", "decline"]);
    expect(callOverlayModel(snap({ phase: "incomingRinging", role: "callee" }), options)?.status).toBe("Sana is calling you");
  });

  test("an incoming ring offers only Decline while Accept is off (D-112) and says so", () => {
    const model = callOverlayModel(snap({ phase: "incomingRinging", role: "callee" }), { ...options, acceptEnabled: false });
    expect(model?.actions.map((action) => action.key)).toEqual(["decline"]);
    expect(model?.note).toBe("Answering calls isn't available in this version yet.");
    expect(callOverlayModel(snap({ phase: "incomingRinging", role: "callee" }), options)?.note).toBeNull();
  });

  test("accepting and joining can be backed out of", () => {
    expect(keys("accepting", { role: "callee" })).toEqual(["decline"]);
    expect(callOverlayModel(snap({ phase: "accepting", role: "callee" }), options)?.status).toBe("Connecting…");
    expect(keys("joining")).toEqual(["hangup"]);
  });

  test("an active call can be ended, and says whether audio is connected", () => {
    expect(keys("active")).toEqual(["hangup"]);
    expect(callOverlayModel(snap({ phase: "active", connected: true }), options)?.status).toBe("On a call with Sana");
    expect(callOverlayModel(snap({ phase: "active", connected: false }), options)?.status).toBe("Connecting audio…");
  });

  test("an ended call shows a fixed reason and can be closed", () => {
    const model = callOverlayModel(snap({ phase: "ended", endedReason: "declined" }), options);
    expect(model?.actions.map((action) => action.key)).toEqual(["dismiss"]);
    expect(model?.status).toBe(endedText("declined"));
  });

  test("Report and Block are offered on every live phase and when ended, but not once the peer is blocked", () => {
    for (const phase of ["outgoingStarting", "outgoingRinging", "incomingRinging", "accepting", "joining", "active"] as const) {
      expect(callOverlayModel(snap({ phase }), options)?.showSafety).toBe(true);
    }
    expect(callOverlayModel(snap({ phase: "ended", endedReason: "hangup" }), options)?.showSafety).toBe(true);
    expect(callOverlayModel(snap({ phase: "ended", endedReason: "blocked" }), options)?.showSafety).toBe(false);
  });

  test("no safety panel without a peer to report or block", () => {
    expect(callOverlayModel(snap({ phase: "outgoingStarting", peerId: null }), options)?.showSafety).toBe(false);
  });

  test("the model carries the displayed gen and call id, nothing else about the peer", () => {
    const model = callOverlayModel(snap({ phase: "active", gen: 9 }), options);
    expect(model).toMatchObject({ gen: 9, callId: CALL_ID, peerId: FRIEND });
    expect(JSON.stringify(model)).not.toMatch(/token|jwt|access_token/i);
  });
});

describe("ended reasons", () => {
  const reasons: EndedReason[] = [
    "hangup", "declined", "cancelled", "expired", "ended", "answeredElsewhere", "blocked", "connection_error", "rate_limited", "mismatch", "unavailable",
    "not_participant", "not_friends", "suspended", "not_adult", "not_warmed_up", "no_mutual_consent", "receiving_off", "quiet_hours", "not_accepted", "ring_expired",
  ];

  test("every reason has a fixed, non-empty text that never repeats the raw code", () => {
    for (const reason of reasons) {
      const text = endedText(reason);
      expect(text.length).toBeGreaterThan(3);
      expect(text).not.toContain("_");
    }
  });

  test("a reason the client does not know falls back to a neutral text, never the raw code", () => {
    expect(endedText("some_new_server_code" as EndedReason)).toBe("The call ended.");
    expect(endedText(null)).toBe("The call ended.");
  });

  test("the key reasons read clearly", () => {
    expect(endedText("connection_error")).toBe("The call lost its connection.");
    expect(endedText("declined")).toBe("The call was declined.");
    expect(endedText("expired")).toBe("No answer. The call timed out.");
    expect(endedText("not_warmed_up")).toBe("Chat a little more before you call this friend.");
  });

  test("privacy: reasons that would reveal the friend's settings or a block or suspension are neutral", () => {
    const friendSide = ["no_mutual_consent", "receiving_off", "quiet_hours"] as const;
    for (const reason of friendSide) expect(endedText(reason)).toBe("This friend can't take calls right now.");
    for (const reason of ["blocked", "not_friends", "suspended", "not_adult", "not_participant", "not_accepted"] as const) {
      expect(endedText(reason)).toBe("This call can't continue.");
    }
  });
});

describe("call actions go to the controller with the DISPLAYED gen and call id", () => {
  const controller = () => ({ accept: jest.fn(), hangUp: jest.fn(), dismiss: jest.fn() });

  test("accept", () => {
    const c = controller();
    runCallAction(c as never, snap({ phase: "incomingRinging", gen: 4 }), "accept");
    expect(c.accept).toHaveBeenCalledWith(4, CALL_ID);
    expect(c.hangUp).not.toHaveBeenCalled();
  });

  test("decline, cancel and hang up are all a hang-up of the displayed call", () => {
    for (const key of ["decline", "cancel", "hangup"] as const) {
      const c = controller();
      runCallAction(c as never, snap({ phase: "active", gen: 5 }), key);
      expect(c.hangUp).toHaveBeenCalledWith(5, CALL_ID);
      expect(c.accept).not.toHaveBeenCalled();
    }
  });

  test("a call without an id yet is hung up with a null id", () => {
    const c = controller();
    runCallAction(c as never, snap({ phase: "outgoingStarting", gen: 2, callId: null }), "cancel");
    expect(c.hangUp).toHaveBeenCalledWith(2, null);
  });

  test("dismiss closes the ended overlay for that gen", () => {
    const c = controller();
    runCallAction(c as never, snap({ phase: "ended", gen: 6, endedReason: "hangup" }), "dismiss");
    expect(c.dismiss).toHaveBeenCalledWith(6);
  });
});

import type { CallController } from "../calls/CallController";
import type { CallSnapshot, EndedReason, PracticeFacts } from "../calls/callTypes";
import { BLOCK_FAILED_TEXT } from "./block";
import { CALL_ENDED_TEXT, CONNECTING_TEXT, END_CALL, lengthText, TIME_OVER_TEXT, TWO_MINUTES_TEXT } from "./practiceTexts";

export type CallActionKey = "accept" | "decline" | "cancel" | "hangup" | "dismiss";

export interface CallAction {
  key: CallActionKey;
  label: string;
  kind: "primary" | "secondary" | "danger";
}

export interface CallOverlayModel {
  /** The displayed generation and call id: every intent carries them back to the controller. */
  gen: number;
  callId: string | null;
  peerId: string | null;
  title: string;
  status: string;
  note: string | null;
  actions: readonly CallAction[];
  showSafety: boolean;
  /** Only a practice call has it: what is said of its time, null for nothing. */
  time?: string | null;
}

const NEUTRAL_END = CALL_ENDED_TEXT;
const FRIEND_SIDE = "This friend can't take calls right now.";
const CANNOT_CONTINUE = "This call can't continue.";

/** Fixed texts only. Reasons that would reveal a friend's settings, a block or a suspension read neutrally. */
const ENDED_TEXT: Record<EndedReason, string> = {
  hangup: NEUTRAL_END,
  declined: "The call was declined.",
  cancelled: "The call was cancelled.",
  expired: "No answer. The call timed out.",
  ended: NEUTRAL_END,
  peerAbsent: NEUTRAL_END, // the overlay names the person instead
  answeredElsewhere: "The call was answered on another device.",
  blocked: CANNOT_CONTINUE,
  connection_error: "The call lost its connection.",
  rate_limited: "Too many attempts. Try again in a little while.",
  mismatch: "The call could not be set up. Try again.",
  unavailable: "Calls are unavailable right now. Try again later.",
  not_participant: CANNOT_CONTINUE,
  not_friends: CANNOT_CONTINUE,
  suspended: CANNOT_CONTINUE,
  not_adult: CANNOT_CONTINUE,
  not_accepted: CANNOT_CONTINUE,
  not_warmed_up: "Chat a little more before you call this friend.",
  no_mutual_consent: FRIEND_SIDE,
  receiving_off: FRIEND_SIDE,
  quiet_hours: FRIEND_SIDE,
  ring_expired: "No answer. The call timed out.",
};

export function endedText(reason: EndedReason | null): string {
  return reason === null ? NEUTRAL_END : (ENDED_TEXT[reason] ?? NEUTRAL_END);
}

const DECLINE_NOTE = "Answering calls isn't available in this version yet.";

function statusAndActions(snapshot: CallSnapshot, peer: string, acceptEnabled: boolean): Pick<CallOverlayModel, "status" | "actions" | "note"> {
  switch (snapshot.phase) {
    case "outgoingStarting":
      return { status: "Calling…", actions: [{ key: "cancel", label: "Cancel", kind: "danger" }], note: null };
    case "outgoingRinging":
      return { status: `Ringing ${peer}…`, actions: [{ key: "cancel", label: "Cancel", kind: "danger" }], note: null };
    case "incomingRinging": {
      const decline: CallAction = { key: "decline", label: "Decline", kind: "danger" };
      const accept: CallAction = { key: "accept", label: "Accept", kind: "primary" };
      return { status: `${peer} is calling you`, actions: acceptEnabled ? [accept, decline] : [decline], note: acceptEnabled ? null : DECLINE_NOTE };
    }
    case "accepting":
      return { status: CONNECTING_TEXT, actions: [{ key: "decline", label: "Cancel", kind: "danger" }], note: null };
    case "joining":
      return { status: CONNECTING_TEXT, actions: [{ key: "hangup", label: END_CALL, kind: "danger" }], note: null };
    case "active":
      return { status: activeStatus(snapshot, peer), actions: [{ key: "hangup", label: END_CALL, kind: "danger" }], note: null };
    default: {
      const status = snapshot.endedReason === "peerAbsent" ? `${peer} is not connected. ${CALL_ENDED_TEXT}` : endedText(snapshot.endedReason);
      return { status, actions: [{ key: "dismiss", label: "Close", kind: "secondary" }], note: null };
    }
  }
}

/** Which buttons the call's screen has now, to notice when another one comes under a finger. */
export const callButtons = (snapshot: CallSnapshot, acceptEnabled: boolean): string =>
  statusAndActions(snapshot, "", acceptEnabled).actions.map((action) => action.key).join();

/** Our room is connected. The other person's absence comes first: without them there is no call, whatever our audio does. */
function activeStatus(snapshot: CallSnapshot, peer: string): string {
  if (snapshot.peerAbsence === "notYet") return `Waiting for ${peer}…`;
  if (snapshot.peerAbsence === "left") return `${peer} is not connected. Waiting…`;
  return snapshot.connected ? `On a call with ${peer}` : "Connecting audio…";
}

/** Whether the call's screen is up, over everything else. */
export const overlayShown = (snapshot: CallSnapshot): boolean => snapshot.phase !== "idle" && snapshot.overlay;

/** What the call overlay shows for a snapshot, or null when it is hidden. Pure: no media, no credentials. */
export function callOverlayModel(snapshot: CallSnapshot, options: { peerLabel: string; acceptEnabled: boolean; blockFailed?: boolean }): CallOverlayModel | null {
  if (!overlayShown(snapshot)) return null;
  const blockFailed = options.blockFailed === true; // F-T-015-710: the call already ended locally, but the person is not blocked
  const shown = statusAndActions(snapshot, options.peerLabel, options.acceptEnabled);
  return {
    gen: snapshot.gen,
    callId: snapshot.callId,
    peerId: snapshot.peerId,
    title: options.peerLabel,
    ...shown,
    ...(snapshot.practice?.time === "timeOver" ? { status: TIME_OVER_TEXT } : {}),
    note: blockFailed ? BLOCK_FAILED_TEXT : shown.note,
    showSafety: snapshot.peerId !== null && (snapshot.endedReason !== "blocked" || blockFailed),
    ...(snapshot.practice === undefined ? {} : { time: timeText(snapshot.phase, snapshot.practice) }),
  };
}

/** From the moment we are in the room: how long the call lasts, later that two minutes are left. */
function timeText(phase: CallSnapshot["phase"], { createdAt, endsAt, time }: PracticeFacts): string | null {
  if (phase !== "active") return null;
  return time === "twoMinutesLeft" ? TWO_MINUTES_TEXT : lengthText(Math.round((Date.parse(endsAt) - Date.parse(createdAt)) / 60_000));
}

/** A press goes to the controller with the gen and call id the user SAW, so a stale press is refused there. */
export function runCallAction(controller: Pick<CallController, "accept" | "hangUp" | "dismiss">, snapshot: CallSnapshot, key: CallActionKey): void {
  if (key === "accept") controller.accept(snapshot.gen, snapshot.callId);
  else if (key === "dismiss") controller.dismiss(snapshot.gen);
  else controller.hangUp(snapshot.gen, snapshot.callId);
}

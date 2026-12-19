import { type CallConsentState } from "@yaarian/shared";

/** Spec text (Amendment 2 §1), shown verbatim while the friendship is not warmed up. */
export const WARMUP_LOCKED_TEXT = "calls unlock after you've chatted a bit";
export const MUTUAL_TEXT = "you can both call";

export interface ConsentToggleView {
  /** The switch can be flipped (false until the friendship is warmed up). */
  enabled: boolean;
  /** Always the user's OWN toggle (`mine`), never the friend's. */
  checked: boolean;
  /** Text under the switch, or null. */
  note: string | null;
  /** The call button is offered only when both sides are on. */
  canCall: boolean;
}

/**
 * View of the per-friend call toggle. It reads ONLY `warmedUp`, `mine` and `mutual` from the server state
 * and shows "you can both call" only when `mutual` is true. When `mine` is on but `mutual` is off it shows
 * nothing, because any hint ("waiting for your friend") would reveal the friend's private toggle.
 * `state === null` (not loaded yet) is the locked view.
 */
export function consentToggleView(state: CallConsentState | null): ConsentToggleView {
  if (state === null || !state.warmedUp) {
    return { enabled: false, checked: false, note: WARMUP_LOCKED_TEXT, canCall: false };
  }
  return {
    enabled: true,
    checked: state.mine,
    note: state.mutual ? MUTUAL_TEXT : null,
    canCall: state.mutual,
  };
}

/** Local state after the user flips the switch, before the server confirms (the server answer replaces it). */
export function optimisticConsent(state: CallConsentState, enabled: boolean): CallConsentState {
  if (!state.warmedUp) return state;
  return { ...state, mine: enabled, mutual: enabled && state.mutual };
}

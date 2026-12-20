/**
 * D-112 rollout switch: callee Accept stays OFF in the shipped build until T-014 Backend A lands. A ring is shown and
 * Decline works, but Accept sends nothing. Flip this (and its test) together with that backend change.
 */
export const CALL_ACCEPT_ENABLED = false;

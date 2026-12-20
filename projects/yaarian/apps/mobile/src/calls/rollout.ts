/**
 * D-112 rollout switch: callee Accept stays OFF in the shipped build until T-014 Backend A lands. A ring is shown and
 * Decline works, but Accept sends nothing. Flip this (and its test) together with that backend change.
 */
export const CALL_ACCEPT_ENABLED = false;

/**
 * The chat "Call" button. Off until native capture is measured on devices (D-004): with the shipped unavailable
 * native stack a started call can never connect, so the button is not offered. Flip with the capture switch.
 */
export const CALL_START_ENABLED = false;

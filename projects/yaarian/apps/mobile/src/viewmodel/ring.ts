import { utcMillis, type Call } from "@yaarian/shared";

const MS_PER_SECOND = 1000;
const TICK_INTERVAL_MS = 250;

/** Whole seconds left until `ringExpiresAt` (rounded up so "1" shows until the last moment), never negative. */
export function ringSecondsLeft(call: Pick<Call, "ringExpiresAt">, nowMs: number): number {
  const remaining = utcMillis(call.ringExpiresAt) - nowMs;
  return remaining <= 0 ? 0 : Math.ceil(remaining / MS_PER_SECOND);
}

export interface RingView {
  phase: "ringing" | "expired";
  secondsLeft: number;
  label: string;
}

/**
 * Countdown derived ONLY from the call's own `ringExpiresAt`, which the server stamps from its configured
 * window (default 60 s, up to 120 s). No window length is hard-coded here.
 */
export function ringView(call: Pick<Call, "ringExpiresAt" | "state">, nowMs: number): RingView {
  const secondsLeft = call.state === "ringing" ? ringSecondsLeft(call, nowMs) : 0;
  if (secondsLeft === 0) return { phase: "expired", secondsLeft: 0, label: "The call wasn't answered in time" };
  return { phase: "ringing", secondsLeft, label: `Ringing… ${secondsLeft}s` };
}

/** Calls `onTick` right away and then every 250 ms; returns a function that stops it. */
export function startRingCountdown(
  call: Pick<Call, "ringExpiresAt" | "state">,
  onTick: (view: RingView) => void,
  now: () => number = Date.now,
): () => void {
  const tick = () => onTick(ringView(call, now()));
  tick();
  const timer = setInterval(tick, TICK_INTERVAL_MS);
  return () => clearInterval(timer);
}

import { canonicalLiveKitOrigin } from "@yaarian/shared";

import { allowsLoopback, type AppEnvironment } from "../config";
import type { FetchGuard } from "./fetchGuard";
import { roomTokenStillValid } from "./roomTokenPolicy";

/** One bounded connect: the SDK gets a finite WebSocket timeout and no automatic retries (a failed upgrade is final). */
export const SIGNALING_CONNECT_TIMEOUT_MS = 10_000;

export type SignalingErrorCode = "insecure_signaling" | "guard_unavailable" | "token_expired" | "aborted" | "connection_failed";

/** The only error this adapter throws: a fixed code, never an SDK message, URL or credential. */
export class SignalingError extends Error {
  readonly code: SignalingErrorCode;

  constructor(code: SignalingErrorCode) {
    super(code);
    this.name = "SignalingError";
    this.code = code;
  }
}

export interface ConnectableRoom {
  connect(url: string, token: string, options: { maxRetries: number; websocketTimeout: number }): Promise<unknown>;
}

export interface ConnectDeps {
  room: ConnectableRoom;
  serverUrl: string;
  /** The build environment; null (unknown) refuses every loopback address. */
  environment: AppEnvironment | null;
  token: string;
  expiresAtMs: number;
  signal: AbortSignal;
  guard: Pick<FetchGuard, "isInstalled" | "protect">;
  sdk: { setLogLevel(level: "silent"): void };
  now: () => number;
}

/**
 * The origin the room JWT may be sent to, or null. It is `wss://` on a DNS hostname, with one exception (D-241 Q2(a),
 * D-269): `ws://` or `wss://` on a loopback host (`127.0.0.1`, `localhost`, `[::1]`) in a build with `__DEV__` whose
 * environment is development or test. Never a path, query, fragment or credentials (F-T-015-715).
 *
 * The layers above this one are not independent locks: `resolveAppEnvironment` and the token schema read the same
 * `__DEV__`, so all of them share that one root. A release build folds `__DEV__` to false here, whatever the caller or
 * the environment variables say. There is deliberately no argument that overrides it.
 */
function signalingOrigin(serverUrl: string, environment: AppEnvironment | null): string | null {
  const allowLocalDev = __DEV__ === true && environment !== null && allowsLoopback(environment);
  const result = canonicalLiveKitOrigin(serverUrl, { allowLocalDev });
  return "origin" in result ? result.origin : null;
}

/**
 * The one place the room JWT enters the SDK. Every refusal happens BEFORE SDK entry: insecure origin, missing egress
 * guard, expired credentials, an aborted slot. The SDK log is silenced and the token protected by the egress guard
 * before the SDK sees it; any SDK failure becomes a fixed code.
 */
export async function connectRoom(deps: ConnectDeps): Promise<void> {
  const { room, serverUrl, environment, token, expiresAtMs, signal, guard, sdk, now } = deps;
  if (signal.aborted) throw new SignalingError("aborted");
  const origin = signalingOrigin(serverUrl, environment);
  if (origin === null) throw new SignalingError("insecure_signaling");
  if (!guard.isInstalled()) throw new SignalingError("guard_unavailable");
  if (!roomTokenStillValid(expiresAtMs, now())) throw new SignalingError("token_expired");
  sdk.setLogLevel("silent");
  guard.protect(token, expiresAtMs);
  try {
    await room.connect(origin, token, { maxRetries: 0, websocketTimeout: SIGNALING_CONNECT_TIMEOUT_MS });
  } catch {
    throw new SignalingError(signal.aborted ? "aborted" : "connection_failed");
  }
  if (signal.aborted) throw new SignalingError("aborted");
}

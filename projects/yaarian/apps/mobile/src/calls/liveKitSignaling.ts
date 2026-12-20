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
  token: string;
  expiresAtMs: number;
  signal: AbortSignal;
  guard: Pick<FetchGuard, "isInstalled" | "protect">;
  sdk: { setLogLevel(level: "silent"): void };
  now: () => number;
}

/** Only a plain `wss://` origin may carry the room JWT: no credentials, path, query or fragment, no `ws://` even on loopback (F-T-015-715). */
function isSecureOrigin(serverUrl: string): boolean {
  try {
    const url = new URL(serverUrl);
    return url.protocol === "wss:" && url.username === "" && url.password === "" && url.search === "" && url.hash === "" && url.pathname === "/";
  } catch {
    return false;
  }
}

/**
 * The one place the room JWT enters the SDK. Every refusal happens BEFORE SDK entry: insecure origin, missing egress
 * guard, expired credentials, an aborted slot. The SDK log is silenced and the token protected by the egress guard
 * before the SDK sees it; any SDK failure becomes a fixed code.
 */
export async function connectRoom(deps: ConnectDeps): Promise<void> {
  const { room, serverUrl, token, expiresAtMs, signal, guard, sdk, now } = deps;
  if (signal.aborted) throw new SignalingError("aborted");
  if (!isSecureOrigin(serverUrl)) throw new SignalingError("insecure_signaling");
  if (!guard.isInstalled()) throw new SignalingError("guard_unavailable");
  if (!roomTokenStillValid(expiresAtMs, now())) throw new SignalingError("token_expired");
  sdk.setLogLevel("silent");
  guard.protect(token, expiresAtMs);
  try {
    await room.connect(serverUrl, token, { maxRetries: 0, websocketTimeout: SIGNALING_CONNECT_TIMEOUT_MS });
  } catch {
    throw new SignalingError(signal.aborted ? "aborted" : "connection_failed");
  }
  if (signal.aborted) throw new SignalingError("aborted");
}

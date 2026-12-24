import type { CallConsentState, Friendship } from "@yaarian/shared";

import type { AppEnvironment } from "../config";
import type { SessionScope } from "../sync/sessionScope";
import { consentToggleView } from "../viewmodel/consent";
import { defaultSchedule } from "../sync/resource";
import { createCallApi } from "./callApi";
import { createCallRuntime, type CallRuntime } from "./callRuntime";
import { installFetchGuard } from "./fetchGuard";
import { createUnavailableNative, type NativeCallDeps } from "./nativeBridges";
import { createSdkMediaRoom, type SdkRoomLike } from "./sdkMediaRoom";

export interface CallScopeOptions {
  selfId: string;
  environment: AppEnvironment | null;
  /** Tests inject the native stack; the app uses the shipped (unavailable) one. */
  native?: NativeCallDeps | undefined;
  now?: (() => number) | undefined;
  setTimer?: ((run: () => void, delayMs: number) => () => void) | undefined;
  acceptEnabled?: boolean | undefined;
  /** Absent: `NATIVE_CAPTURE_ENABLED`, which is false. Only the development test screen in `dev/` passes it (T-039 S4.2a). */
  captureEnabled?: boolean | undefined;
}

/** The SDK is loaded on first use (a join), never at startup or when the call layer mounts. */
function loadSdk(): typeof import("livekit-client") {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("livekit-client") as typeof import("livekit-client");
}

function shippedNative(): NativeCallDeps {
  return createUnavailableNative({
    guard: installFetchGuard(),
    sdk: { setLogLevel: (level) => loadSdk().setLogLevel(level as never) },
    createRoom: () => createSdkMediaRoom(new (loadSdk().Room)() as unknown as SdkRoomLike),
  });
}

/**
 * The session's one call runtime, owned by its scope (closed with it, so a 401 or sign-out destroys the call before
 * anything else is sent). Null once the scope is draining or closed.
 */
export function callRuntimeFor(scope: SessionScope, options: CallScopeOptions): CallRuntime | null {
  return scope.owned("calls", () =>
    createCallRuntime({
      api: createCallApi(scope.api, { environment: options.environment }),
      bus: scope.bus,
      selfId: options.selfId,
      environment: options.environment,
      blockPeer: (peerId) => scope.api.block({ accountId: peerId }),
      native: options.native ?? shippedNative(),
      now: options.now ?? Date.now,
      setTimer: options.setTimer ?? defaultSchedule,
      ...(options.acceptEnabled === undefined ? {} : { acceptEnabled: options.acceptEnabled }),
      ...(options.captureEnabled === undefined ? {} : { captureEnabled: options.captureEnabled }),
    }),
  );
}

/**
 * The chat Call button's handler, or undefined (no button) while the start switch is off, there is no runtime, or the
 * server-confirmed consent state does not show this friendship warmed up with both sides on (F-T-015-712). The backend
 * stays the authority; this only keeps the app from offering a call it already knows would be refused.
 */
export function startCallHandler(
  runtime: CallRuntime | null,
  friendship: Pick<Friendship, "id" | "friend">,
  startEnabled: boolean,
  consent: CallConsentState | null = null,
): (() => void) | undefined {
  if (!startEnabled || runtime === null) return undefined;
  if (consent === null || consent.friendshipId !== friendship.id || !consentToggleView(consent).canCall) return undefined;
  return () => runtime.controller.start(friendship.id, friendship.friend);
}

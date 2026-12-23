import type { AppEnvironment } from "../config";
import type { BusEvent } from "../events/bus";
import type { ScopeOwned } from "../sync/sessionScope";
import type { CallApi } from "./callApi";
import { CallController } from "./CallController";
import { NATIVE_CAPTURE_ENABLED } from "./captureConfig";
import { createLiveKitMedia } from "./liveKitMedia";
import type { NativeCallDeps } from "./nativeBridges";
import { CALL_ACCEPT_ENABLED } from "./rollout";

interface BusLike {
  subscribe(listener: (event: BusEvent) => void): () => void;
}

export interface CallRuntimeDeps {
  api: CallApi;
  bus: BusLike;
  selfId: string;
  /** The build environment, for the signaling gate. */
  environment: AppEnvironment | null;
  blockPeer: (peerId: string) => Promise<void>;
  native: NativeCallDeps;
  now: () => number;
  setTimer: (run: () => void, delayMs: number) => () => void;
  acceptEnabled?: boolean;
  captureEnabled?: boolean;
}

export interface CallRuntime extends ScopeOwned {
  readonly controller: CallController;
  /** D-112: whether this runtime lets the callee accept (the UI hides Accept when false). */
  readonly acceptEnabled: boolean;
}

/**
 * One call controller, its room adapter and its event subscription for one signed-in session. The session scope owns it:
 * `close` (a 401, scope close) destroys the controller synchronously so nothing is sent afterwards; `finish` (sign-out
 * drain) hangs up the live call first, then closes. The hang-up REST request is already on the wire when `finish`
 * returns; it is not awaited, because the scope bounds the drain and the local teardown is what matters.
 */
export function createCallRuntime(deps: CallRuntimeDeps): CallRuntime {
  const { native } = deps;
  const media = createLiveKitMedia({
    sessionId: deps.selfId,
    environment: deps.environment,
    createRoom: native.createRoom,
    audio: native.audio,
    capture: native.capture,
    captureEnabled: deps.captureEnabled ?? NATIVE_CAPTURE_ENABLED,
    guard: native.guard,
    sdk: native.sdk,
    now: deps.now,
  });
  const acceptEnabled = deps.acceptEnabled ?? CALL_ACCEPT_ENABLED;
  const controller = new CallController({
    api: deps.api,
    selfId: deps.selfId,
    now: deps.now,
    setTimer: deps.setTimer,
    media,
    acceptEnabled,
    blockPeer: deps.blockPeer,
  });
  const unsubscribe = deps.bus.subscribe((event) => controller.handleEvent(event));
  let closed = false;

  const close = (): void => {
    if (closed) return;
    closed = true;
    unsubscribe();
    controller.destroy();
  };

  return {
    controller,
    acceptEnabled,
    close,
    finish: () => {
      if (!closed) {
        const { gen, callId } = controller.snapshot();
        controller.hangUp(gen, callId);
      }
      close();
      return Promise.resolve();
    },
  };
}

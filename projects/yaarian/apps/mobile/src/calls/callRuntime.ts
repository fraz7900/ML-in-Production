import type { AppEnvironment } from "../config";
import type { BusEvent } from "../events/bus";
import type { ScopeOwned } from "../sync/sessionScope";
import { overlayShown } from "../viewmodel/callUi";
import { nextPeerLabel, type PeerLabel } from "../viewmodel/peerLabel";
import type { CallApi, PracticeCallApi } from "./callApi";
import { CallController } from "./CallController";
import type { CallSnapshot } from "./callTypes";
import { NATIVE_CAPTURE_ENABLED } from "./captureConfig";
import { createLiveKitMedia } from "./liveKitMedia";
import type { NativeCallDeps } from "./nativeBridges";
import { CALL_ACCEPT_ENABLED } from "./rollout";

interface BusLike {
  subscribe(listener: (event: BusEvent) => void): () => void;
}

export interface CallRuntimeDeps {
  api: CallApi;
  practiceApi?: PracticeCallApi;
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
  /**
   * The handle of the person on the shown call: `found` in the friend list, else the one kept for them, so that neither
   * a removed friendship nor a call screen built anew loses it (F-T-041-1041). Memory only, gone with the call.
   */
  peerName(snapshot: CallSnapshot, found: string | undefined): string | null;
  /** The phone's microphone question of the native side the calls use, for asking before a practice call. */
  requestMicrophone(): Promise<"granted" | "denied">;
}

/**
 * One call controller, its room adapter and its event subscription for one signed-in session. The session scope owns it:
 * `close` (a 401, scope close) destroys the controller synchronously so nothing is sent afterwards; `finish` (sign-out
 * drain) hangs up the live call first, closes media immediately, and resolves once tracked `act` requests settle
 * (bounded by the scope's drain timeout).
 */
export function createCallRuntime(deps: CallRuntimeDeps): CallRuntime {
  const { native } = deps;
  const inFlightActs = new Set<Promise<void>>();
  const track = <T>(request: Promise<T>): Promise<T> => {
    const settled = request.then(
      () => undefined,
      () => undefined,
    );
    inFlightActs.add(settled);
    void settled.finally(() => inFlightActs.delete(settled));
    return request;
  };
  const trackedApi: CallApi = { ...deps.api, act: (callId, action, signal) => track(deps.api.act(callId, action, signal)) };
  const { practiceApi } = deps;
  const trackedPractice = practiceApi && { ...practiceApi, end: (callId: string, signal?: AbortSignal) => track(practiceApi.end(callId, signal)) };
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
    api: trackedApi,
    selfId: deps.selfId,
    now: deps.now,
    setTimer: deps.setTimer,
    media,
    acceptEnabled,
    blockPeer: deps.blockPeer,
    ...(trackedPractice === undefined ? {} : { practiceApi: trackedPractice }),
  });
  const unsubscribe = deps.bus.subscribe((event) => controller.handleEvent(event));
  let closed = false;
  let keptPeer: PeerLabel | null = null;
  const keepPeer = (snapshot: CallSnapshot, found?: string): void => {
    keptPeer = nextPeerLabel(keptPeer, snapshot.peerId, found ?? snapshot.practice?.peerName ?? undefined, overlayShown(snapshot));
  };
  const unwatchPeer = controller.subscribe((snapshot) => keepPeer(snapshot)); // the call ends while no screen draws it

  const close = (): void => {
    if (closed) return;
    closed = true;
    unsubscribe();
    unwatchPeer();
    keptPeer = null;
    controller.destroy();
  };

  return {
    controller,
    acceptEnabled,
    requestMicrophone: () => native.capture.requestPermission(),
    peerName: (snapshot, found) => {
      keepPeer(snapshot, found);
      return keptPeer?.name ?? null;
    },
    close,
    finish: () => {
      if (!closed) {
        const { gen, callId } = controller.snapshot();
        controller.hangUp(gen, callId);
      }
      const pending = [...inFlightActs];
      close();
      return pending.length === 0 ? Promise.resolve() : Promise.all(pending).then(() => undefined);
    },
  };
}

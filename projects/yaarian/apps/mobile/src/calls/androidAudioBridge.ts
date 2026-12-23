import type { AudioConfiguration } from "@livekit/react-native";

import { defaultSchedule } from "../sync/resource";
import { createAudioQueue, type AudioAck, type AudioBridge, type AudioQueue, type AudioRoute } from "./audioQueue";

/**
 * Earpiece-first order for Android voice calls. The library defaults to speaker before earpiece
 * (`@livekit/react-native/android/.../AudioSwitchManager.java:120-124`), so this must be configured before `start()`.
 */
export const EARPIECE_FIRST_OUTPUTS = ["bluetooth", "headset", "earpiece", "speaker"] as const;

/** Maximum time to wait for `getAudioOutputs()` to reflect a started or stopped audio session. */
export const AUDIO_CONFIRM_TIMEOUT_MS = 2_000;

/** Polling interval while waiting for native audio output state. */
export const AUDIO_POLL_INTERVAL_MS = 25;

/** Short bound for the one final read performed after the main deadline passes (F-T-039-441). */
export const AUDIO_FINAL_READ_TIMEOUT_MS = 250;

/** The slice of `@livekit/react-native`'s `AudioSession` used by this bridge. */
export interface AndroidAudioSession {
  configureAudio(config: AudioConfiguration): Promise<unknown>;
  startAudioSession(): Promise<unknown>;
  stopAudioSession(): Promise<unknown>;
  getAudioOutputs(): Promise<readonly string[]>;
  selectAudioOutput(deviceId: string): Promise<unknown>;
}

export interface AndroidAudioBridgeDeps {
  session: AndroidAudioSession;
  now?: () => number;
  schedule?: (run: () => void, delayMs: number) => () => void;
  timeoutMs?: number;
  pollIntervalMs?: number;
}

const defaultNow = (): number => performance.now();

type StepResult<T> = { ok: true; value: T } | { ok: false };

/**
 * Runs one native step bounded by the remaining time budget using the injected cancellable timer.
 * Any throw or late settlement after timeout is ignored so it cannot reject or mutate bridge state.
 */
function bounded<T>(
  work: () => Promise<T>,
  remainingMs: number,
  schedule: (run: () => void, delayMs: number) => () => void,
): Promise<StepResult<T>> {
  if (remainingMs <= 0) return Promise.resolve({ ok: false });
  return new Promise<StepResult<T>>((resolve) => {
    let settled = false;
    let cancel = (): void => undefined;
    const finish = (result: StepResult<T>): void => {
      if (settled) return;
      settled = true;
      cancel();
      resolve(result);
    };
    cancel = schedule(() => finish({ ok: false }), remainingMs);
    let pending: Promise<T>;
    try {
      pending = work();
    } catch {
      finish({ ok: false });
      return;
    }
    pending.then(
      (value) => finish({ ok: true, value }),
      () => finish({ ok: false }),
    );
  });
}

function waitTimer(ms: number, schedule: (run: () => void, delayMs: number) => () => void): Promise<void> {
  return new Promise<void>((resolve) => {
    schedule(resolve, Math.max(0, ms));
  });
}

const COMMUNICATION_AUDIO_TYPE = {
  manageAudioFocus: true,
  audioMode: "inCommunication",
  audioFocusMode: "gain",
  audioStreamType: "voiceCall",
  audioAttributesUsageType: "voiceCommunication",
  audioAttributesContentType: "speech",
} as const;

/**
 * Development-only JavaScript `AudioBridge` over `@livekit/react-native`'s `AudioSession` (D-272, D-307).
 *
 * `startAudioSession` and `stopAudioSession` post work to the main thread and return immediately
 * (`LivekitReactNativeModule.kt:120-127`, `AudioSwitchManager.java:127-158`). This bridge polls `getAudioOutputs()`
 * (`LivekitReactNativeModule.kt:130-134`, `AudioSwitchManager.java:175-181`) until the expected state appears or the
 * 2-second deadline expires, followed by at most one final read bounded by 250 ms (D-307 (1)).
 *
 * "Stopped" may be confirmed in two cases only:
 * 1. An empty output list after a filled list was seen for this session (D-272), because right after `start()` before
 *    the first device callback the list is also empty.
 * 2. `startAudioSession` was never called since the last confirmed stop, because nothing of ours can be running
 *    (D-307 (2)).
 *
 * Known limit (fail closed): if `start()` times out after `startAudioSession` was dispatched and native actually
 * started the session, `sawOutputsSinceStart` remains `false`, so the next `stop()` cannot confirm an empty list as
 * stopped and returns `applied: false`. The queue keeps ownership uncertain and refuses later calls until the app is
 * restarted.
 *
 * Known limit (F-T-039-448): each native module instance owns its own `AudioSwitchManager`
 * (`LivekitReactNativeModule.kt:33`), and `invalidate()` does not stop it (`LivekitReactNativeModule.kt:232-234`).
 * A JS reload during a call therefore needs a force-stop of the app; the new bridge cannot see the old audio session.
 *
 * `selectAudioOutput` resolves before the main-thread work runs (`LivekitReactNativeModule.kt:137-140`,
 * `AudioSwitchManager.java:185`), and no JS getter exposes the selected route, so `setRoute` always answers
 * `applied: false` with the last confirmed `sessionActive` value.
 */
export function createAndroidAudioBridge(deps: AndroidAudioBridgeDeps): AudioBridge {
  const { session, now = defaultNow, schedule = defaultSchedule, timeoutMs = AUDIO_CONFIRM_TIMEOUT_MS, pollIntervalMs = AUDIO_POLL_INTERVAL_MS } = deps;
  let confirmedActive = false;
  let sawOutputsSinceStart = false;
  let startDispatched = false;

  const finalRead = async (predicate: (outputs: readonly string[]) => boolean): Promise<boolean> => {
    const read = await bounded(() => session.getAudioOutputs(), AUDIO_FINAL_READ_TIMEOUT_MS, schedule);
    return read.ok && predicate(read.value);
  };

  const waitFor = async (deadline: number, predicate: (outputs: readonly string[]) => boolean): Promise<boolean> => {
    while (true) {
      const remaining = deadline - now();
      if (remaining <= 0) return finalRead(predicate); // F-T-039-441: one final read after JS pause / deadline
      const read = await bounded(() => session.getAudioOutputs(), remaining, schedule);
      if (!read.ok) return deadline - now() <= 0 ? finalRead(predicate) : false; // final read on deadline timeout; immediate false on throw
      if (predicate(read.value)) return true;
      const waitLeft = deadline - now();
      if (waitLeft <= 0) return finalRead(predicate);
      await waitTimer(Math.min(pollIntervalMs, waitLeft), schedule);
    }
  };

  const ack = (applied: boolean, sessionActive: boolean): AudioAck => ({ applied, sessionActive, route: "default" });

  return {
    start: async () => {
      sawOutputsSinceStart = false;
      const deadline = now() + timeoutMs;
      const configured = await bounded(
        () =>
          session.configureAudio({
            android: {
              preferredOutputList: [...EARPIECE_FIRST_OUTPUTS],
              audioTypeOptions: { ...COMMUNICATION_AUDIO_TYPE },
            },
          }),
        deadline - now(),
        schedule,
      );
      if (!configured.ok) return ack(false, confirmedActive);
      const started = await bounded(
        () => {
          startDispatched = true; // F-T-039-481: set only when startAudioSession is actually called
          return session.startAudioSession();
        },
        deadline - now(),
        schedule,
      );
      if (!started.ok) return ack(false, confirmedActive);
      const filled = await waitFor(deadline, (outputs) => outputs.length > 0);
      if (!filled) return ack(false, confirmedActive);
      sawOutputsSinceStart = true;
      confirmedActive = true;
      return ack(true, true);
    },
    stop: async () => {
      const hadStart = startDispatched;
      const hadFilled = sawOutputsSinceStart;
      const deadline = now() + timeoutMs;
      const stopped = await bounded(() => session.stopAudioSession(), deadline - now(), schedule);
      if (!stopped.ok) return ack(false, confirmedActive);
      if (!hadStart) {
        // F-T-039-442: startAudioSession was never dispatched since the last confirmed stop.
        sawOutputsSinceStart = false;
        confirmedActive = false;
        return ack(true, false);
      }
      if (!hadFilled) return ack(false, confirmedActive);
      const emptied = await waitFor(deadline, (outputs) => outputs.length === 0);
      if (!emptied) return ack(false, confirmedActive);
      sawOutputsSinceStart = false;
      confirmedActive = false;
      startDispatched = false;
      return ack(true, false);
    },
    setRoute: async (route: AudioRoute) => {
      // F-T-039-443 (S5): which output follows when speaker is turned off with a headset connected is decided in S5.
      await bounded(() => session.selectAudioOutput(route === "speaker" ? "speaker" : "earpiece"), timeoutMs, schedule);
      return ack(false, confirmedActive);
    },
  };
}

function loadAudioSession(): AndroidAudioSession {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { AudioSession } = require("@livekit/react-native") as typeof import("@livekit/react-native");
  return AudioSession;
}

const lazyAudioSession: AndroidAudioSession = {
  configureAudio: (config) => loadAudioSession().configureAudio(config),
  startAudioSession: () => loadAudioSession().startAudioSession(),
  stopAudioSession: () => loadAudioSession().stopAudioSession(),
  getAudioOutputs: () => loadAudioSession().getAudioOutputs(),
  selectAudioOutput: (deviceId) => loadAudioSession().selectAudioOutput(deviceId),
};

let sharedAndroidAudioQueue: AudioQueue | null = null;

/**
 * The ONE process-wide audio queue for Android development builds. Created lazily on first use (and the SDK module is
 * loaded only when a method is invoked), and always returns the same instance so two sessions never share two queues.
 */
export function getAndroidAudioQueue(): AudioQueue {
  if (sharedAndroidAudioQueue === null) {
    sharedAndroidAudioQueue = createAudioQueue(createAndroidAudioBridge({ session: lazyAudioSession }));
  }
  return sharedAndroidAudioQueue;
}

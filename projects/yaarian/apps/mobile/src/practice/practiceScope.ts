/**
 * The session's one asker runtime (T-041 S7 P4c): server, joiner and call controller put together. With the switch off
 * nothing is created: no runtime, request, timer or listener.
 */
import type { AccountId } from "@yaarian/shared";

import { createPracticeCallApi } from "../calls/callApi";
import type { CallRuntime } from "../calls/callRuntime";
import { PRACTICE_SCREENS_ENABLED } from "../calls/rollout";
import { newRequestKey } from "../session/installId";
import { defaultSchedule } from "../sync/resource";
import type { SessionScope } from "../sync/sessionScope";
import { createAskJoiner } from "./askJoiner";
import { createPracticeApi } from "./practiceApi";
import { createPracticeRuntime, type PracticeRuntime } from "./PracticeRuntime";

export interface PracticeScopeOptions {
  selfId: AccountId;
  /** The session's call runtime, made before this one, so that it hears every server event first. */
  calls: CallRuntime | null;
  now?: () => number;
  setTimer?: (run: () => void, delayMs: number) => () => void;
}

/** Null with the switch off, without calls, and once the scope is draining or closed. */
export function practiceRuntimeFor(scope: SessionScope, options: PracticeScopeOptions): PracticeRuntime | null {
  const { selfId, calls, now = Date.now, setTimer = defaultSchedule } = options;
  if (!PRACTICE_SCREENS_ENABLED || calls === null) return null;
  return scope.owned("practice", () => {
    const { controller } = calls;
    const server = createPracticeCallApi(scope.api);
    const joiner = createAskJoiner({
      calls: controller,
      read: server.get,
      end: server.end,
      takeBack: (callId) => controller.takeBackPractice(callId),
      bus: scope.bus,
      selfId,
      setTimer,
      report: (slot) => runtime.callSlot(slot),
    });
    const runtime: PracticeRuntime = createPracticeRuntime({
      api: createPracticeApi(scope.api),
      endCall: server.end,
      bus: scope.bus,
      selfId,
      now,
      setTimer,
      newKey: newRequestKey,
      joiner,
    });
    controller.subscribe(joiner.observe);
    joiner.observe(controller.snapshot());
    return runtime;
  });
}

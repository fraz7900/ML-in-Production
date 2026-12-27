/**
 * The session's one practice object, both sides (T-041 S7 P4c, P6b3): server, joiners, runtimes and call controller put
 * together. With the switch off nothing is created: no runtime, request, timer or listener.
 */
import type { AccountId } from "@yaarian/shared";
import { AppState } from "react-native";

import { createPracticeCallApi } from "../calls/callApi";
import type { CallRuntime } from "../calls/callRuntime";
import { PRACTICE_SCREENS_ENABLED } from "../calls/rollout";
import { newRequestKey } from "../session/installId";
import { defaultSchedule } from "../sync/resource";
import type { SessionScope } from "../sync/sessionScope";
import { createAnswerJoiner } from "./answerJoiner";
import { createAnswerRuntime, type AnswerRuntime } from "./AnswerRuntime";
import { createAskJoiner } from "./askJoiner";
import { createMeeting, type Meeting, type PracticeSession } from "./meeting";
import { createMicrophone } from "./microphone";
import { createOwnState } from "./ownState";
import { createPracticeApi } from "./practiceApi";
import { createPracticeRuntime } from "./PracticeRuntime";

export interface PracticeScopeOptions {
  selfId: AccountId;
  /** The session's call runtime, made before this one, so that it hears every server event first. */
  calls: CallRuntime | null;
  now?: () => number;
  setTimer?: (run: () => void, delayMs: number) => () => void;
}

/** Null with the switch off, without calls, and once the scope is draining or closed. */
export function practiceRuntimeFor(scope: SessionScope, options: PracticeScopeOptions): PracticeSession | null {
  const { selfId, calls, now = Date.now, setTimer = defaultSchedule } = options;
  if (!PRACTICE_SCREENS_ENABLED || calls === null) return null;
  return scope.owned("practice", ({ api: client }) => {
    const { controller } = calls;
    const server = createPracticeCallApi(client);
    const api = createPracticeApi(client);
    const own = createOwnState(api.ownState, api.setRequests);
    const answerJoiner = createAnswerJoiner({
      calls: controller,
      bus: scope.bus,
      selfId,
      peerName: (requestId) => answer.nameOf(requestId),
      report: (slot) => meeting.answerSlot(slot),
    });
    const answer: AnswerRuntime = createAnswerRuntime({
      api,
      calls: { ...server, accept: (requestId, signal) => own.watching(server.accept(requestId, signal)) },
      bus: scope.bus,
      selfId,
      now,
      setTimer,
      joiner: answerJoiner,
      readProfile: (accountId) => client.getProfile(accountId),
      subscribeBlocks: (listener) => controller.subscribeBlocks(listener),
    });
    const askJoiner = createAskJoiner({
      calls: controller,
      read: server.get,
      end: server.end,
      takeBack: (callId) => controller.takeBackPractice(callId),
      bus: scope.bus,
      selfId,
      setTimer,
      report: (slot) => meeting.askerSlot(slot),
    });
    const asker = createPracticeRuntime({
      api: {
        ...api,
        create: (input) => own.watching(api.create(input)),
        // The asker's lists also go to the asked person's side: a request crossing mine becomes a card.
        list: () => {
          const heard = answer.listStarted();
          const sent = api.list();
          void sent.then(heard, () => undefined);
          return sent;
        },
      },
      endCall: server.end,
      bus: scope.bus,
      selfId,
      now,
      setTimer,
      newKey: newRequestKey,
      joiner: askJoiner,
      askedTheirs: (request) => answer.askedAgain(request),
    });
    const microphone = createMicrophone({
      request: () => calls.requestMicrophone(),
      inBackground: () => AppState.currentState === "background",
      setTimer,
    });
    const meeting: Meeting = createMeeting(asker, answer, own, microphone);
    for (const joiner of [askJoiner, answerJoiner]) {
      controller.subscribe(joiner.observe);
      joiner.observe(controller.snapshot());
    }
    return meeting.session;
  });
}

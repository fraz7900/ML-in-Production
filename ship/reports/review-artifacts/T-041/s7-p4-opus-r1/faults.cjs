// My own faults, one line each: [file, from, to]. Each must fit exactly once.
const r = "practice/PracticeRuntime.ts";
const j = "practice/askJoiner.ts";
const s = "practice/practiceScope.ts";
const a = "SignedInApp.tsx";

module.exports = {
  // Not a fault: a trial correction of F-T-041-2355 (the old net is dropped when a new join begins).
  "fix-2355": [r, "        held = null;\n", '        held = null;\n        timers.get("join")?.();\n        timers.delete("join");\n'],
  // P4a
  "r-timer-not-replaced": [r, "    timers.get(timer)?.();\n", ""],
  "r-clock-goes-back": [r, "clock = Math.max(clock, deps.now()); // never back", "clock = deps.now();"],
  "r-create-failure-not-told": [r, '(error: unknown) => feed({ type: "failed", of: "create", failure: practiceFailure(error) }),', "() => undefined,"],
  "r-read-failure-not-told": [r, '(error: unknown) => feed({ type: "failed", of: "read", asked, requestId, failure: practiceFailure(error) }),', "() => undefined,"],
  "r-list-failure-not-told": [r, '(error: unknown) => feed({ type: "failed", of: "list", asked, failure: practiceFailure(error) }),', "() => undefined,"],
  "r-cancel-failure-not-told": [r, '(error: unknown) => feed({ type: "failed", of: "cancel", requestId, failure: practiceFailure(error) }),', "() => undefined,"],
  "r-received-event-ignored": [r, 'event.type === "talk.request.received" || event.type', "event.type"],
  "r-foreground-as-online": [r, 'foreground: () => feed({ type: "foreground" })', 'foreground: () => feed({ type: "online" })'],
  "r-dismiss-does-nothing": [r, 'dismiss: () => tap({ type: "cancel" })', "dismiss: () => undefined"],
  "r-cancel-open-does-nothing": [r, 'cancelOpen: () => tap({ type: "cancelOpen" })', "cancelOpen: () => undefined"],
  "r-events-heard-after-close": [r, "    unsubscribe();\n", ""],
  "r-offline-not-shown": [r, "refusal, offline, canRetry };", "refusal, offline: false, canRetry };"],
  "r-listeners-told-unchanged": [r, "    if (same(shown, now)) return;\n", ""],
  // P4a2
  "r-end-limit-60s": [r, "const END_ANSWER_LIMIT_MS = 10_000;", "const END_ANSWER_LIMIT_MS = 60_000;"],
  "r-end-not-broken-off": [r, "      abort.abort();\n      ended();", "      ended();"],
  "r-net-at-join": [r, 'if (effect.timer === "join") netDelayMs = effect.delayMs;\n        else arm(', 'if (effect.timer === "join") netDelayMs = effect.delayMs;\n        arm('],
  "r-held-not-forgotten": [r, "        held = null;\n", ""],
  "r-sign-out-cancels-held": [r, 'if (!(state.phase === "joining" && state.request?.callId === held)) feed', "feed"],
  "r-sign-out-never-cancels": [r, 'if (!(state.phase === "joining" && state.request?.callId === held)) feed({ type: "cancel" });', ""],
  "r-sign-out-does-not-wait": [r, "        if (state.leaving === null) resolve();\n", "        resolve();\n"],
  "r-sign-out-never-settles": [r, "    if (state.leaving === null) signedOut?.();\n", ""],
  "r-tap-while-signing-out": [r, "if (!signingOut) feed(input);", "feed(input);"],
  "r-retry-while-signing-out": [r, "      const key = signingOut || closed ? null : deps.newKey();\n      if (key !== null)", "      const key = closed ? null : deps.newKey();\n      if (key !== null)"],
  "r-end-limits-stay-after-close": [r, "for (const stop of [...timers.values(), ...endLimits]) stop();", "for (const stop of timers.values()) stop();"],
  "r-silent-lost": [r, 'over: (silent) => feed({ type: "joinOver", callId, silent })', 'over: () => feed({ type: "joinOver", callId, silent: false })'],
  "r-both-send-end": [r, "(joiner.stop(callId) ?? deps.endCall(callId, abort.signal)).then(ended, ended);", "void joiner.stop(callId);\n    deps.endCall(callId, abort.signal).then(ended, ended);"],
  // P4b
  "j-403-ends": [j, "return giveUp(attempt, !refused);", "return giveUp(attempt, true);"],
  "j-403-repeats": [j, "if (refused || pause === undefined)", "if (pause === undefined)"],
  "j-read-limit-stays-while-busy": [j, "        stopLimit();\n        handOver", "        handOver"],
  "j-refresh-each-second": [j, "      deps.calls.refresh();\n      after(attempt, BUSY_LIMIT_MS", "      after(attempt, BUSY_LIMIT_MS"],
  "j-busy-asks-again-5s": [j, "const BUSY_PAUSE_MS = 1_000;", "const BUSY_PAUSE_MS = 5_000;"],
  "j-busy-limit-5s": [j, "const BUSY_LIMIT_MS = 10_000;", "const BUSY_LIMIT_MS = 5_000;"],
  "j-ended-event-of-any-call": [j, ' && event.callId === attempt.effect.callId) giveUp', ") giveUp"],
  "j-ended-event-while-busy-ignored": [j, "!attempt.held && event.type", "!attempt.held && !attempt.busy && event.type"],
  "j-silent-lost": [j, "onOver: (silent) => say(attempt, { silent })", "onOver: () => say(attempt, { silent: false })"],
  "j-slot-told-late": [j, "    settle(attempt);\n    observe(deps.calls.snapshot());\n    if (word", "    settle(attempt);\n    if (word"],
  "j-own-call-is-talking": [j, 'if (own || !overlayShown(snapshot)) return "free";', 'if (!overlayShown(snapshot)) return "free";'],
  "j-ended-screen-is-free": [j, 'if (own || !overlayShown(snapshot)) return "free";', 'if (own || !overlayShown(snapshot) || snapshot.phase === "ended") return "free";'],
  "j-stop-any-call": [j, "attempt === null || attempt.done || attempt.effect.callId !== callId", "attempt === null || attempt.done"],
  "j-stop-does-not-abort": [j, "    attempt.abort.abort();\n", ""],
  "j-close-keeps-listening": [j, "      if (current !== null) settle(current);\n      unsubscribe();", "      if (current !== null) settle(current);"],
  "j-name-dropped": [j, 'peerName: name === "" ? null : name,', "peerName: null,"],
  // P4c
  "s-switch-ignored": [s, "if (!PRACTICE_SCREENS_ENABLED || calls === null) return null;", "if (calls === null) return null;"],
  "s-end-of-friend": [s, "endCall: server.end,", "endCall: (id) => server.get(id),"],
  "s-joiner-end-not-sent": [s, "      end: server.end,\n      takeBack", "      end: () => Promise.resolve(),\n      takeBack"],
  "s-made-before-calls": [s, "    joiner.observe(controller.snapshot());\n", ""],
  "a-online-at-every-status": [a, '          if (status === "open") {\n            practiceRef.current?.online();\n', '          practiceRef.current?.online();\n          if (status === "open") {\n'],
};

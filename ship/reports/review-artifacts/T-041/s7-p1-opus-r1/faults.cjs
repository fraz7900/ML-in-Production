// Single faults of the reviewer. Applied by transform.cjs while jest reads the file; no tracked file is changed.
const api = "src/practice/practiceApi.ts";
const calls = "src/calls/callApi.ts";
const evidence = "src/calls/callEvidence.ts";
const errorText = "src/viewmodel/errorText.ts";
const endpoints = "src/api/endpoints.ts";
const installId = "src/session/installId.ts";

module.exports = {
  // The friend's calls (shared code)
  "friend-act-union": [calls, "body: { callId: CallId.parse(callId), action },\n        response: CallViewResponse,", "body: { callId: CallId.parse(callId), action },\n        response: CallViewResponse.or(CallViewResponse) as unknown as typeof CallViewResponse,"],
  "friend-get-union": [calls, "path: callPath(callId), response: CallViewResponse,", "path: callPath(callId), response: CallViewResponse.or(CallViewResponse) as unknown as typeof CallViewResponse,"],
  // P1
  "p1-401-is-no-answer": [api, "if (status === 0) return", "if (status === 0 || status === 401) return"],
  "p1-400-is-server": [api, "if (status >= 500) return", "if (status >= 500 || status === 400) return"],
  "p1-other-4xx-is-server": [api, "if (status !== 409 && status !== 429) return { kind: \"failed\" };", "if (status !== 409 && status !== 429) return { kind: status === 400 ? \"failed\" : \"server\" };"],
  "p1-logs-the-failure": [api, "  const { status, code } = error;", "  const { status, code } = error;\n  console.warn(\"practice\", status, code);"],
  "p1-logs-the-choice": [api, "const body = TalkRequestCreate.parse(input);", "const body = TalkRequestCreate.parse(input);\n      console.log(body);"],
  "p1-logs-a-refused-reply": [api, "(request) => request.id === id)", "(request) => request.id === id || (console.warn(request), false))"],
  "p1-limit-texts-swapped": [errorText, "case \"day_limit\":\n      return \"You have asked often in the last 24 hours. Please try again later.\";\n    case \"person_limit\":", "case \"person_limit\":\n      return \"You have asked often in the last 24 hours. Please try again later.\";\n    case \"day_limit\":"],
  "p1-one-text-for-two-words": [errorText, "return \"Practice calls are not available to you right now.\";", "return \"A practice call isn't possible right now.\";"],
  "p1-list-of-one": [endpoints, "items: z.array(TalkRequest).max(MAX_LIST_ITEMS)", "items: z.array(TalkRequest).max(1)"],
  "p1-limit-off-for-own-state": [api, "(await inTime((signal) => client.send({ method: \"GET\", path: PATHS.myPractice, response: PracticeOwnState, signal }))).state", "(await client.send({ method: \"GET\", path: PATHS.myPractice, response: PracticeOwnState })).state"],
  "p1-key-any-version": [installId, "return TalkRequestCreate.shape.idempotencyKey.parse(nativeRandomUUID());", "return nativeRandomUUID();"],
  "p1-id-not-in-path": [endpoints, "`/v1/talk-requests/${id}/actions`", "`/v1/talk-requests/actions`"],
  // P2a
  "p2a-signal-dropped": [calls, "export function createPracticeCallApi(client: ApiClient): PracticeCallApi {\n  const withSignal = (signal: AbortSignal | undefined) => (signal === undefined ? {} : { signal });", "export function createPracticeCallApi(client: ApiClient): PracticeCallApi {\n  const withSignal = (_signal: AbortSignal | undefined) => ({});"],
  "p2a-get-no-header": [calls, "response: practiceCallResponse((call) => call.id === id),\n        headers: CALL_VIEW_HEADERS,\n        ...withSignal(signal),\n      });\n    },\n    end:", "response: practiceCallResponse((call) => call.id === id),\n        ...withSignal(signal),\n      });\n    },\n    end:"],
  "p2a-marker-always-true": [calls, "PracticeCallView => ({ call, acceptedByThisSession }));", "PracticeCallView => ({ call, acceptedByThisSession: true }));"],
  "p2a-identity-no-callee": [evidence, "    call.callee === expected.calleeId &&\n    call.requestId", "    call.requestId"],
  "p2a-identity-no-caller": [evidence, "    call.caller === expected.callerId &&\n    call.callee === expected.calleeId &&\n    call.requestId", "    call.callee === expected.calleeId &&\n    call.requestId"],
};
